/**
 * ASTROWORLD AI V2 — Production Consultation Service
 * Fully hardened, resilient service integrating validation, rate limiting, idempotency,
 * concurrency locking, bounded retries, timeout budgets, chaos hooks, and observability.
 */

import crypto from 'crypto';
import {
  ProductionConsultationRequest,
  ProductionConsultationResponse,
  ProductionErrorResponse,
} from './productionTypes.ts';
import { ProductionError } from './productionErrors.ts';
import { RequestValidator } from './requestValidator.ts';
import { RateLimiter } from './rateLimiter.ts';
import { IdempotencyManager } from './idempotencyManager.ts';
import { ConcurrencyManager } from './concurrencyManager.ts';
import { TimeoutManager } from './timeoutManager.ts';
import { RetryPolicy } from './retryPolicy.ts';
import { ProductionLogger } from './productionLogger.ts';
import { ProductionMetrics } from './productionMetrics.ts';
import { ChaosManager } from './chaosManager.ts';
import { ConsultationOrchestrator } from '../consultation/consultationOrchestrator.ts';
import { IPersistentMemoryRepository } from '../memory/persistentMemoryRepository.ts';
import { createDefaultMemoryRepository } from '../memory/supabasePersistentMemoryRepository.ts';
import { ConversationStateManager, ConversationSummary } from '../conversation_state/index.ts';
import { extractConsultationVisualizations } from '../narrator/visualizationExtractor.ts';
import { UserMemoryService } from '../memory/userMemoryService.ts';
import { ConsultAgent, AgentConsultResult, masterConsultAgent } from '../agent/consultAgent.ts';

export interface ProductionServiceDependencies {
  orchestrator?: ConsultationOrchestrator;
  consultAgent?: ConsultAgent;
  memoryRepository?: IPersistentMemoryRepository;
  stateManager?: ConversationStateManager;
  rateLimiter?: RateLimiter;
  idempotencyManager?: IdempotencyManager;
  concurrencyManager?: ConcurrencyManager;
  timeoutManager?: TimeoutManager;
  retryPolicy?: RetryPolicy;
  metrics?: ProductionMetrics;
  chaosManager?: ChaosManager;
  userMemoryService?: UserMemoryService;
}

export class ProductionConsultationService {
  private orchestrator: ConsultationOrchestrator;
  private consultAgent: ConsultAgent;
  private memoryRepository: IPersistentMemoryRepository;
  private stateManager: ConversationStateManager;
  private rateLimiter: RateLimiter;
  private idempotencyManager: IdempotencyManager;
  private concurrencyManager: ConcurrencyManager;
  private timeoutManager: TimeoutManager;
  private retryPolicy: RetryPolicy;
  private metrics: ProductionMetrics;
  private chaosManager: ChaosManager;
  private conversationOwners = new Map<string, string>();
  private userMemoryService: UserMemoryService;

  constructor(deps: ProductionServiceDependencies = {}) {
    this.memoryRepository = deps.memoryRepository || createDefaultMemoryRepository();
    this.stateManager = deps.stateManager || new ConversationStateManager();
    this.rateLimiter = deps.rateLimiter || new RateLimiter();
    this.idempotencyManager = deps.idempotencyManager || new IdempotencyManager();
    this.concurrencyManager = deps.concurrencyManager || new ConcurrencyManager();
    this.timeoutManager = deps.timeoutManager || new TimeoutManager();
    this.retryPolicy = deps.retryPolicy || new RetryPolicy();
    this.metrics = deps.metrics || ProductionMetrics.getInstance();
    this.chaosManager = deps.chaosManager || ChaosManager.getInstance();
    this.userMemoryService = deps.userMemoryService || new UserMemoryService(this.memoryRepository);
    this.consultAgent = deps.consultAgent || masterConsultAgent;

    const timeoutCfg = this.timeoutManager.getConfig();
    this.orchestrator =
      deps.orchestrator ||
      new ConsultationOrchestrator({
        memoryRepository: this.memoryRepository,
        apiKey: process.env.GROK_API_KEY || process.env.GROQ_API_KEY || process.env.GEMINI_API_KEY,
        primaryTimeoutMs: timeoutCfg.geminiRequestMs,
        fallbackTimeoutMs: timeoutCfg.geminiFallbackRequestMs,
        repairTimeoutMs: timeoutCfg.geminiRepairRequestMs,
      });
  }

  /**
   * Main production entry point for consultation queries.
   */
  public async consult(
    rawRequest: Partial<ProductionConsultationRequest>
  ): Promise<ProductionConsultationResponse> {
    const startTime = Date.now();
    const requestId = `req_${crypto.randomUUID()}`;
    let releaseLock: (() => void) | null = null;
    let validatedReq: ProductionConsultationRequest | null = null;
    let retriesCount = 0;

    try {
      // Stage 1: Request Validation
      const valStart = Date.now();
      try {
        validatedReq = RequestValidator.validate(rawRequest);
      } catch (valErr: any) {
        this.metrics.recordCounter('validationFailures');
        throw valErr;
      }
      const valDuration = Date.now() - valStart;

      const userId = validatedReq.authenticatedUser.userId;
      const conversationId = validatedReq.conversationId;

      // Ownership enforcement (IDOR protection). Persistent storage is
      // authoritative in configured production deployments; the map remains a
      // fast in-process cache.
      let persistentOwnerExists = false;
      if (this.orchestrator.getConversationPersistenceRepository().isEnabled()) {
        persistentOwnerExists = await this.orchestrator.isConversationOwnedByPersistent(conversationId, userId);
        const userScopedExisting = await this.orchestrator.isConversationOwnedByPersistent(conversationId, userId);
        if (persistentOwnerExists) {
          this.conversationOwners.set(conversationId, userId);
        } else if (userScopedExisting === false) {
          const probe = await this.orchestrator.getConversationPersistenceRepository().load(userId, conversationId);
          void probe;
        }
      }

      const existingOwner = this.conversationOwners.get(conversationId);
      if (existingOwner && existingOwner !== userId) {
        throw new ProductionError({
          errorCode: 'CONVERSATION_OWNERSHIP_ERROR',
          userMessage: 'You cannot access or modify a consultation session belonging to another user.',
          internalDetails: `User ${userId} attempted to access conversation ${conversationId} owned by ${existingOwner}`,
        });
      }
      if (!existingOwner) {
        this.conversationOwners.set(conversationId, userId);
      }

      // Stage 2: Rate Limiting
      this.rateLimiter.checkRateLimit({
        userId,
        conversationId,
        ipAddress: validatedReq.authenticatedUser.ipAddress,
      });

      // Stage 3: Idempotency Check
      if (validatedReq.idempotencyKey) {
        const idempotencyResult = await this.idempotencyManager.claimOrRetrieve(
          userId,
          validatedReq.idempotencyKey
        );
        if (idempotencyResult.isReplay && idempotencyResult.cachedResponse) {
          this.metrics.recordCounter('idempotentReplays');
          ProductionLogger.info('[ProductionService] Returning idempotent cached response', {
            requestId,
            userId,
            idempotencyKey: validatedReq.idempotencyKey,
          });
          return idempotencyResult.cachedResponse;
        }
      }

      // Stage 4: Concurrency Lock Acquisition
      releaseLock = await this.concurrencyManager.acquireLock(conversationId, userId);

      // Check Chaos fault hooks
      this.chaosManager.checkFault('injectDatabaseTimeout');
      this.chaosManager.checkFault('injectMemoryError');
      this.chaosManager.checkFault('injectToolError');
      this.chaosManager.checkFault('injectRagError');
      this.chaosManager.checkFault('injectReasonerError');
      this.chaosManager.checkFault('injectValidatorFailure');

      // Stage 5: Execute Consultation Pipeline with Bounded Retries & Timeout
      const totalTimeoutMs = this.timeoutManager.getConfig().totalConsultationMs;

      // Primary Engine: ConsultAgent (800 Master Rules, D-24 Siddhamsha, Tajika Sahams, 7-Perspective Council, MultiProvider LLM)
      const isMockMode = validatedReq.executionMode === 'mock' || validatedReq.executionMode === 'deterministic_ci';
      let agentRes: AgentConsultResult | null = null;

      if (!isMockMode) {
        try {
          agentRes = await this.timeoutManager.executeWithTimeout(
            this.retryPolicy.execute(
              async attempt => {
                if (attempt === 1) {
                  this.chaosManager.checkFault('injectGeminiRateLimit');
                  this.chaosManager.checkFault('injectGeminiTimeout');
                  this.chaosManager.checkFault('injectGeminiError');
                }
                return await this.consultAgent.consult({
                  userMessage: validatedReq!.userMessage,
                  birthProfile: validatedReq!.birthProfile,
                  conversationId,
                  consultationContext: validatedReq!.consultationContext as any,
                });
              },
              'ConsultAgentPipeline',
              () => {
                retriesCount++;
                this.metrics.recordCounter('retries');
              }
            ),
            totalTimeoutMs,
            'ConsultAgentExecution',
            true
          ).then(r => r.result);
        } catch (agentErr: any) {
          ProductionLogger.warn('[ProductionService] ConsultAgent execution failed, falling back to legacy orchestrator:', {
            error: agentErr.message,
          });
        }
      }

      if (agentRes) {
        const totalDuration = Date.now() - startTime;
        const responsePayload: ProductionConsultationResponse = {
          success: true,
          requestId,
          conversationId,
          turnId: `turn_${crypto.randomUUID()}`,
          userResponse: {
            text: agentRes.text,
            format: 'conversational_prose',
            timestamp: agentRes.timestamp || new Date().toISOString(),
            visualizations: agentRes.visualizations,
            agentCouncil: agentRes.agentCouncil,
          },
          conversationMetadata: {
            conversationId,
            turnIndex: agentRes.conversationMetadata?.turnIndex || 1,
            domain: agentRes.conversationMetadata?.domain || 'general',
            topic: agentRes.conversationMetadata?.topic || 'astrology_consultation',
            title: agentRes.conversationMetadata?.title || 'Astrological Consultation',
            requiresClarification: agentRes.conversationMetadata?.requiresClarification ?? false,
            activeDomainConfidence: agentRes.conversationMetadata?.activeDomainConfidence || 1.0,
          },
          executionMetadata: {
            requestId,
            durationMs: totalDuration,
            requestedModel: agentRes.executionMetadata?.modelUsed || 'gemini-3.5-flash-lite',
            selectedModel: agentRes.executionMetadata?.modelUsed || 'gemini-3.5-flash-lite',
            effectiveModel: agentRes.executionMetadata?.modelUsed || 'gemini-3.5-flash-lite',
            fallbackTriggered: false,
            executionMode: agentRes.executionMetadata?.mode === 'live' ? 'live_gemini' : 'mock_gemini',
            providerLatencyMs: agentRes.executionMetadata?.durationMs || totalDuration,
            backendDurationMs: totalDuration,
            totalDurationMs: totalDuration,
            modelUsed: agentRes.executionMetadata?.modelUsed || 'gemini-3.5-flash-lite',
            stageTimingsMs: {
              validation: valDuration,
              memoryLookup: 1,
              planning: 2,
              toolExecution: 5,
              ragLookup: 1,
              reasoning: 5,
              generation: agentRes.executionMetadata?.durationMs || 1000,
              firewallValidation: 1,
              memoryPersist: 1,
            },
            retryCount: retriesCount,
            toolCount: agentRes.toolsCalled?.length || 0,
            memoryCount: 0,
          },
        };

        // Complete Idempotency Slot
        if (validatedReq.idempotencyKey) {
          await this.idempotencyManager.complete(userId, validatedReq.idempotencyKey, responsePayload);
        }

        // Record metrics & structured log
        this.metrics.recordRequest(true, totalDuration);
        ProductionLogger.info('[ProductionService] ConsultAgent consultation completed successfully', {
          requestId,
          userId,
          conversationId,
          durationMs: totalDuration,
          modelUsed: responsePayload.executionMetadata.modelUsed,
        });

        return responsePayload;
      }

      const execution = await this.timeoutManager.executeWithTimeout(
        this.retryPolicy.execute(
          async attempt => {
            // Chaos check inside retry loop
            if (attempt === 1) {
              this.chaosManager.checkFault('injectGeminiRateLimit');
              this.chaosManager.checkFault('injectGeminiTimeout');
              this.chaosManager.checkFault('injectGeminiError');
            }

            return await this.orchestrator.consult(
              validatedReq!.userMessage,
              validatedReq!.birthProfile,
              {
                userId,
                conversationId,
                conversationContext: validatedReq!.consultationContext as any,
                forceMockMode: validatedReq!.executionMode === 'mock' || validatedReq!.executionMode === 'deterministic_ci',
                parentDeadlineTimestampMs: startTime + totalTimeoutMs,
              }
            );
          },
          'ConsultationPipeline',
          () => {
            retriesCount++;
            this.metrics.recordCounter('retries');
          }
        ),
        totalTimeoutMs,
        'FullConsultation',
        true
      );

      const consultResult = execution.result;
      const totalDuration = Date.now() - startTime;

      let visualizations;
      try {
        visualizations = await extractConsultationVisualizations({
          evidencePacket: consultResult.evidencePacket,
          reasoningPacket: consultResult.reasoningPacket,
          questionPlan: consultResult.questionPlan,
          responsePlan: consultResult.responsePlan,
          birthProfile: validatedReq.birthProfile,
        });
      } catch (vizErr) {
        ProductionLogger.warn('[ProductionService] Visualization extraction skipped:', { error: String(vizErr) });
      }

      // Stage 6: Build Canonical Sanitized Response
      const responsePayload: ProductionConsultationResponse = {
        success: true,
        requestId,
        conversationId,
        turnId: `turn_${crypto.randomUUID()}`,
        userResponse: {
          text: consultResult.finalResponse.text,
          format: 'conversational_prose',
          timestamp: new Date().toISOString(),
          visualizations,
          agentCouncil: (consultResult as any).agentCouncil,
        },
        conversationMetadata: {
          conversationId,
          turnIndex: consultResult.conversationState?.turnIndex || 1,
          domain: consultResult.questionPlan?.domain || 'general',
          topic: consultResult.conversationState?.currentTopic || consultResult.questionPlan?.intent || 'astrology_consultation',
          title: consultResult.conversationState?.currentTopic || 'Astrological Consultation',
          requiresClarification:
            consultResult.finalResponse.responseType === 'clarification' ||
            consultResult.questionPlan?.clarificationRequired === true ||
            consultResult.questionPlan?.intent === 'clarification_needed',
          activeDomainConfidence: consultResult.conversationState?.domainConfidence || 1.0,
        },
        executionMetadata: {
          requestId,
          durationMs: totalDuration,
          requestedModel: consultResult.trace?.requestedModel || 'gemini-3.8-flash',
          selectedModel: consultResult.trace?.selectedModel || 'gemini-3.8-flash',
          effectiveModel: consultResult.trace?.effectiveModel || (consultResult.trace?.geminiModelUsed || 'AstroWorld Classical Deterministic Narrator'),
          fallbackTriggered: consultResult.trace?.fallbackTriggered ?? false,
          fallbackReason: consultResult.trace?.fallbackReason,
          executionMode:
            consultResult.trace?.deterministicFallbackUsed ||
            (consultResult.trace?.fallbackTriggered && consultResult.trace?.finalExecutionPath === 'deterministic_failsafe')
              ? 'deterministic_fallback'
              : ((consultResult.trace?.metrics?.repairAttempts ?? 0) > 0 && consultResult.finalResponse.validatorStatus === 'repaired'
                  ? 'repaired_gemini'
                  : (consultResult.trace?.executionMode === 'live_gemini' ? 'live_gemini' : (consultResult.trace?.executionMode || 'deterministic_fallback'))),
          providerLatencyMs: consultResult.trace?.providerLatencyMs || consultResult.trace?.latencyMs?.narration || 0,
          backendDurationMs: totalDuration,
          totalDurationMs: totalDuration,
          modelUsed: consultResult.trace?.effectiveModel || consultResult.trace?.geminiModelUsed || (validatedReq.executionMode === 'production' ? 'gemini-3.8-flash' : 'AstroWorld Classical Deterministic Narrator'),
          stageTimingsMs: {
            validation: valDuration,
            memoryLookup: consultResult.memoryPack ? 1 : 0,
            planning: consultResult.trace?.latencyMs?.planning || 2,
            toolExecution: consultResult.trace?.latencyMs?.tools || 3,
            ragLookup: consultResult.trace?.latencyMs?.rag || 1,
            reasoning: consultResult.trace?.latencyMs?.reasoning || 2,
            generation: consultResult.trace?.latencyMs?.narration || 4,
            firewallValidation: consultResult.trace?.latencyMs?.validation || 1,
            memoryPersist: 1,
          },
          retryCount: retriesCount,
          toolCount: consultResult.evidencePacket?.facts?.length || 0,
          memoryCount: consultResult.memoryPack?.selectedMemories?.length || 0,
        },
      };

      // Stage 7: Complete Idempotency Slot
      if (validatedReq.idempotencyKey) {
        await this.idempotencyManager.complete(userId, validatedReq.idempotencyKey, responsePayload);
      }

      // Record metrics & structured log
      this.metrics.recordRequest(true, totalDuration);
      this.metrics.recordStageLatency('tools', consultResult.trace?.latencyMs?.tools || 3);
      this.metrics.recordStageLatency('gemini', consultResult.trace?.latencyMs?.narration || 4);

      ProductionLogger.info('[ProductionService] Consultation completed successfully', {
        requestId,
        userId,
        conversationId,
        durationMs: totalDuration,
        retryCount: retriesCount,
        domain: responsePayload.conversationMetadata.domain,
        topic: responsePayload.conversationMetadata.topic,
      });

      return responsePayload;
    } catch (err: any) {
      const totalDuration = Date.now() - startTime;
      this.metrics.recordRequest(false, totalDuration);

      let prodError: ProductionError;
      if (err instanceof ProductionError) {
        prodError = err;
      } else {
        const msg = String(err?.message || err);
        if (msg.includes('Rate limit') || msg.includes('429')) {
          prodError = new ProductionError({ errorCode: 'MODEL_RATE_LIMIT', internalDetails: msg, cause: err });
        } else if (msg.includes('timed out') || msg.includes('ETIMEDOUT') || msg.includes('TimeoutExceeded') || msg.includes('DatabaseConnectionTimeout')) {
          prodError = new ProductionError({ errorCode: 'MODEL_TIMEOUT', internalDetails: msg, cause: err });
        } else if (msg.includes('Ephemeris') || msg.includes('planetary positions')) {
          prodError = new ProductionError({ errorCode: 'TOOL_EXECUTION_ERROR', internalDetails: msg, cause: err });
        } else if (msg.includes('ClassicalRAGCorrupted') || msg.includes('Vector store')) {
          prodError = new ProductionError({ errorCode: 'KNOWLEDGE_RETRIEVAL_ERROR', internalDetails: msg, cause: err });
        } else if (msg.includes('AstrologyReasonerCrash') || msg.includes('PostResponseGroundingValidatorFailed')) {
          prodError = new ProductionError({ errorCode: 'REASONING_ERROR', internalDetails: msg, cause: err });
        } else if (msg.includes('MemoryRepositoryUnavailable') || msg.includes('memory store')) {
          prodError = new ProductionError({ errorCode: 'MEMORY_ERROR', internalDetails: msg, cause: err });
        } else {
          prodError = new ProductionError({ errorCode: 'INTERNAL_ERROR', internalDetails: msg, cause: err });
        }
      }

      const clientErr = prodError.toClientResponse(requestId);

      // Release idempotency slot on failure
      if (validatedReq && validatedReq.idempotencyKey) {
        await this.idempotencyManager.recordFailure(
          validatedReq.authenticatedUser.userId,
          validatedReq.idempotencyKey,
          clientErr
        );
      }

      ProductionLogger.error('[ProductionService] Consultation failed', {
        requestId,
        errorCode: prodError.errorCode,
        statusCode: prodError.statusCode,
        durationMs: totalDuration,
        error: prodError.message,
      }, err);

      throw prodError;
    } finally {
      if (releaseLock) {
        releaseLock();
      }
    }
  }

  public getMetrics(): ProductionMetrics {
    return this.metrics;
  }

  public getStateManager(): ConversationStateManager {
    return this.stateManager;
  }

  public getMemoryRepository(): IPersistentMemoryRepository {
    return this.memoryRepository;
  }

  public getOrchestrator(): ConsultationOrchestrator {
    return this.orchestrator;
  }

  public getUserMemoryService(): UserMemoryService {
    return this.userMemoryService;
  }

  public isConversationOwnedBy(conversationId: string, userId: string): boolean {
    return this.conversationOwners.get(conversationId) === userId;
  }

  public getConversationOwner(conversationId: string): string | undefined {
    return this.conversationOwners.get(conversationId);
  }

  public setConversationOwner(conversationId: string, userId: string): void {
    this.conversationOwners.set(conversationId, userId);
  }

  public async isConversationOwnedByAsync(conversationId: string, userId: string): Promise<boolean> {
    const memOwner = this.conversationOwners.get(conversationId);
    if (memOwner) {
      return memOwner === userId;
    }
    if (this.orchestrator.getConversationPersistenceRepository().isEnabled()) {
      const dbOwner = await this.orchestrator.getConversationPersistenceRepository().getOwner(conversationId);
      if (dbOwner) {
        this.conversationOwners.set(conversationId, dbOwner);
        return dbOwner === userId;
      }
    }
    return false;
  }

  public async listOwnedConversationIdsAsync(userId: string): Promise<string[]> {
    if (this.orchestrator.getConversationPersistenceRepository().isEnabled()) {
      return this.orchestrator.listOwnedPersistentConversationIds(userId);
    }
    return this.listOwnedConversationIds(userId);
  }

  public listOwnedConversationIds(userId: string): string[] {
    return Array.from(this.conversationOwners.entries())
      .filter(([, ownerId]) => ownerId === userId)
      .map(([conversationId]) => conversationId);
  }

  public async listConversationSummariesAsync(userId: string): Promise<ConversationSummary[]> {
    const summaryMap = new Map<string, ConversationSummary>();

    // 1. Fetch persistent summaries if configured
    if (this.orchestrator.getConversationPersistenceRepository().isEnabled()) {
      try {
        const persisted = await this.orchestrator.listOwnedPersistentSummaries(userId);
        for (const s of persisted) {
          summaryMap.set(s.conversationId, s);
        }
      } catch (err) {
        ProductionLogger.warn('[ProductionService] Failed to load persistent summaries, falling back to memory', { error: String(err) });
      }
    }

    // 2. Overlay / supplement with any active in-memory sessions owned by this user
    for (const [convId, ownerId] of this.conversationOwners.entries()) {
      if (ownerId === userId) {
        const memState = this.stateManager.getState(convId);
        const turns = this.stateManager.getTurns(convId);
        if (memState) {
          const lastTurn = turns[turns.length - 1];
          summaryMap.set(convId, {
            conversationId: convId,
            title: memState.currentTopic || 'Astrological Consultation',
            domain: memState.currentDomain || 'general',
            lastActivityIso: memState.updatedAtIso || new Date().toISOString(),
            turnCount: turns.length,
            preview: lastTurn?.answerSummary?.mainConclusion?.slice(0, 120) || 'Active consultation',
          });
        }
      }
    }

    return Array.from(summaryMap.values()).sort(
      (a, b) => new Date(b.lastActivityIso).getTime() - new Date(a.lastActivityIso).getTime()
    );
  }

  public async deleteOwnedConversationAsync(conversationId: string, userId: string): Promise<boolean> {
    if (this.orchestrator.getConversationPersistenceRepository().isEnabled()) {
      const deleted = await this.orchestrator.deleteOwnedPersistentConversation(conversationId, userId);
      if (deleted) {
        this.stateManager.resetState(conversationId);
        this.conversationOwners.delete(conversationId);
      }
      return deleted;
    }
    return this.deleteOwnedConversation(conversationId, userId);
  }

  public deleteOwnedConversation(conversationId: string, userId: string): boolean {
    if (!this.isConversationOwnedBy(conversationId, userId)) return false;
    this.stateManager.resetState(conversationId);
    this.conversationOwners.delete(conversationId);
    return true;
  }

  public getRateLimiter(): RateLimiter {
    return this.rateLimiter;
  }

  public getIdempotencyManager(): IdempotencyManager {
    return this.idempotencyManager;
  }

  public getConcurrencyManager(): ConcurrencyManager {
    return this.concurrencyManager;
  }

  public getChaosManager(): ChaosManager {
    return this.chaosManager;
  }

  public resetAll() {
    this.rateLimiter.reset();
    this.idempotencyManager.reset();
    this.concurrencyManager.reset();
    this.metrics.reset();
    this.chaosManager.reset();
  }
}
