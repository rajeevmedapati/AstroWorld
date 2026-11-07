/**
 * ASTROWORLD AI V2 — Unified API Router
 * Single canonical pipeline for neuro-symbolic Vedic astrology consultations.
 */

import { Router, Request, Response } from 'express';
import { optionalAuthenticateRequest, authenticateRequest, getAuthenticatedUser, requireAdmin } from '../../middleware/authMiddleware.ts';
import { validateBirthProfile } from '../schemas/birthProfile.ts';
import { ProductionConsultationService } from '../production/productionConsultationService.ts';
import { ProductionError } from '../production/productionErrors.ts';

// Shared Singletons
export const productionConsultationService = new ProductionConsultationService();
export const userMemoryService = productionConsultationService.getUserMemoryService();

function getIpAddress(req: Request): string {
  return req.ip || '0.0.0.0';
}

// ---------------------------------------------------------------------------
// AI V2 Router — Canonical Pipeline
// ---------------------------------------------------------------------------
export const aiV2Router = Router();

aiV2Router.get('/status', (_req: Request, res: Response) => {
  res.json({
    system: 'AstroWorld AI V2',
    status: 'operational',
    phase: 'production-convergence',
  });
});

aiV2Router.post('/v1/consult', optionalAuthenticateRequest, async (req: Request, res: Response) => {
  try {
    const authenticatedUser = req.authenticatedUser || { userId: 'guest_user', role: 'user' as const };
    const idempotencyKey =
      (req.headers['idempotency-key'] as string) ||
      (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined);

    const response = await productionConsultationService.consult({
      authenticatedUser: {
        userId: authenticatedUser.userId,
        email: authenticatedUser.email,
        role: authenticatedUser.role,
        ipAddress: getIpAddress(req),
      },
      conversationId: req.body?.conversationId || ('conv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)),
      userMessage: req.body?.userMessage || req.body?.message || req.body?.question,
      birthProfile: req.body?.birthProfile,
      idempotencyKey,
      clientTurnId: req.body?.clientTurnId,
      locale: req.body?.locale,
      timezone: req.body?.timezone,
      executionMode: req.body?.executionMode,
      consultationContext: req.body?.consultationContext || req.body?.conversationContext,
    });

    if (response.executionMetadata.cachedOrIdempotent) {
      res.setHeader('X-Idempotent-Replay', 'true');
    }

    res.status(200).json(response);
  } catch (err: unknown) {
    if (err instanceof ProductionError) {
      if (err.retryAfterSeconds) {
        res.setHeader('Retry-After', String(err.retryAfterSeconds));
      }
      res.status(err.statusCode).json(err.toClientResponse('req_' + Date.now()));
      return;
    }

    console.error('[AI V2] canonical consult failure:', err);
    res.status(500).json({
      success: false,
      errorCode: 'INTERNAL_ERROR',
      statusCode: 500,
      userMessage: 'An unexpected internal error occurred during the consultation.',
      timestamp: new Date().toISOString(),
    });
  }
});

// SSE Streaming Consultation Endpoint
aiV2Router.post('/v1/consult/stream', optionalAuthenticateRequest, async (req: Request, res: Response) => {
  try {
    const authenticatedUser = req.authenticatedUser || { userId: 'guest_user', role: 'user' as const };

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', process.env.NODE_ENV === 'test' || req.headers.connection === 'close' ? 'close' : 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // Disable nginx buffering

    // Send initial connection event
    res.write('event: connected\n');
    res.write(`data: ${JSON.stringify({ timestamp: new Date().toISOString() })}\n\n`);

    // Handle client disconnect
    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
      }
    });

    const sendEvent = (event: string, data: any) => {
      if (clientDisconnected || res.writableEnded) return;
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    try {
      // Send planning stage
      sendEvent('stage', { stage: 'planning', message: 'Analyzing your question...' });

      const idempotencyKey =
        (req.headers['idempotency-key'] as string) ||
        (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined);

      // Execute consultation (full response)
      const response = await productionConsultationService.consult({
        authenticatedUser: {
          userId: authenticatedUser.userId,
          email: authenticatedUser.email,
          role: authenticatedUser.role,
          ipAddress: getIpAddress(req),
        },
        conversationId: req.body?.conversationId || ('conv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)),
        userMessage: req.body?.userMessage || req.body?.message || req.body?.question,
        birthProfile: req.body?.birthProfile,
        idempotencyKey,
        clientTurnId: req.body?.clientTurnId,
        locale: req.body?.locale,
        timezone: req.body?.timezone,
        executionMode: req.body?.executionMode,
        consultationContext: req.body?.consultationContext || req.body?.conversationContext,
      });

      // Send computation stage
      sendEvent('stage', { stage: 'computing', message: 'Calculating astrological factors...' });

      // Stream the response text token-by-token
      const fullText = response.userResponse.text || '';
      const words = fullText.split(/(\s+)/); // Split by whitespace but keep delimiters
      const isTestEnv = process.env.NODE_ENV === 'test' || req.body?.executionMode === 'mock';

      for (let i = 0; i < words.length; i++) {
        if (clientDisconnected || res.writableEnded) break;

        sendEvent('token', { token: words[i], index: i });

        // Simulate token streaming delay in development (no delay in test/mock mode)
        if (!isTestEnv) {
          await new Promise(resolve => setTimeout(resolve, 20));
        }
      }

      // Send visualizations if present
      if (response.userResponse.visualizations) {
        sendEvent('visualization', { visualizations: response.userResponse.visualizations });
      }

      // Send agent council if present
      if (response.userResponse.agentCouncil) {
        sendEvent('council', { agentCouncil: response.userResponse.agentCouncil });
      }

      // Send completion metadata
      sendEvent('complete', {
        conversationId: response.conversationId,
        turnId: response.turnId,
        conversationMetadata: response.conversationMetadata,
        executionMetadata: response.executionMetadata,
        userResponse: response.userResponse,
        cached: response.executionMetadata.cachedOrIdempotent,
        timestamp: new Date().toISOString(),
      });

      if (!res.writableEnded) {
        res.end();
      }
    } catch (streamError: any) {
      if (streamError instanceof ProductionError) {
        sendEvent('error', {
          errorCode: streamError.errorCode,
          statusCode: streamError.statusCode,
          message: streamError.userMessage,
          retryable: streamError.isRetryable,
        });
      } else {
        sendEvent('error', {
          errorCode: 'STREAM_ERROR',
          statusCode: 500,
          message: 'An error occurred during streaming consultation.',
        });
      }
      if (!res.writableEnded) {
        res.end();
      }
    }
  } catch (err: unknown) {
    console.error('[AI V2] SSE stream setup failure:', err);

    // If headers not sent, send JSON error
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        errorCode: 'STREAM_SETUP_ERROR',
        statusCode: 500,
        userMessage: 'Failed to establish streaming connection.',
        timestamp: new Date().toISOString(),
      });
    } else {
      res.end();
    }
  }
});

// Authenticated Endpoints (Metrics, Memory, Conversations)
aiV2Router.use(authenticateRequest);

aiV2Router.get('/metrics', requireAdmin, (_req: Request, res: Response) => {
  res.json({ success: true, metrics: productionConsultationService.getMetrics().getSnapshot() });
});

// Memory Endpoints
aiV2Router.get('/memory', async (req: Request, res: Response) => {
  try {
    const { userId } = getAuthenticatedUser(req);
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const status = typeof req.query.status === 'string' ? (req.query.status as any) : undefined;
    const memories = await userMemoryService.listMemories(userId, {
      categories: category ? [category as any] : undefined,
      status,
    });
    res.json({ success: true, count: memories.length, memories });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Failed to list memories' });
  }
});

aiV2Router.get('/memory/summary', async (req: Request, res: Response) => {
  try {
    const { userId } = getAuthenticatedUser(req);
    const summary = await userMemoryService.formatUserVisibleSummary(userId);
    res.json({ success: true, summary });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Failed to get memory summary' });
  }
});

aiV2Router.post('/memory', async (req: Request, res: Response) => {
  try {
    const { userId } = getAuthenticatedUser(req);
    const { category, key, value, sensitivity, tags, expiresAt } = req.body || {};

    if (!category || !key || !value) {
      res.status(400).json({ success: false, error: 'category, key, and value are required fields.' });
      return;
    }

    const result = await userMemoryService.createOrUpdateMemory(userId, {
      userId,
      category,
      key,
      value,
      sourceType: 'user_explicit',
      sensitivity: sensitivity || 'normal',
      tags: Array.isArray(tags) ? tags : [],
      expiresAt,
    });

    if (!result.success) {
      res.status(400).json({ success: false, error: result.error });
      return;
    }

    res.status(201).json({ success: true, memory: result.memory });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Failed to create memory' });
  }
});

aiV2Router.get('/memory/:id', async (req: Request, res: Response) => {
  try {
    const { userId } = getAuthenticatedUser(req);
    const memory = await userMemoryService.getMemory(userId, req.params.id);
    if (!memory) {
      res.status(404).json({ success: false, error: 'Memory record not found' });
      return;
    }
    res.json({ success: true, memory });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Failed to get memory' });
  }
});

aiV2Router.delete('/memory/:id', async (req: Request, res: Response) => {
  try {
    const { userId } = getAuthenticatedUser(req);
    const deleted = await userMemoryService.deleteMemory(userId, req.params.id);
    if (!deleted) {
      res.status(404).json({ success: false, error: 'Memory record not found' });
      return;
    }
    res.json({ success: true, message: 'Memory successfully deleted' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Failed to delete memory' });
  }
});

aiV2Router.delete('/memory', async (req: Request, res: Response) => {
  try {
    const { userId } = getAuthenticatedUser(req);
    const count = await userMemoryService.clearUserMemory(userId);
    res.json({ success: true, clearedCount: count, message: 'All memories successfully cleared' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Failed to clear memories' });
  }
});

// Conversation Sessions Endpoints
aiV2Router.get('/conversations', async (req: Request, res: Response) => {
  try {
    const { userId } = getAuthenticatedUser(req);
    const summaries = await productionConsultationService.listConversationSummariesAsync(userId);
    res.json({ success: true, conversations: summaries });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Failed to list conversations' });
  }
});

aiV2Router.get('/conversations/:id', async (req: Request, res: Response) => {
  try {
    const { userId } = getAuthenticatedUser(req);
    const conversationId = req.params.id;

    if (!(await productionConsultationService.isConversationOwnedByAsync(conversationId, userId))) {
      res.status(404).json({ success: false, error: 'Conversation not found' });
      return;
    }

    const stateManager = productionConsultationService.getStateManager();
    let state = stateManager.getState(conversationId);
    let turns = stateManager.getTurns(conversationId);

    if (!state) {
      const orchestrator = productionConsultationService.getOrchestrator();
      const repo = orchestrator.getConversationPersistenceRepository();
      if (repo.isEnabled()) {
        const stored = await repo.load(userId, conversationId);
        if (stored) {
          state = stored.state;
          turns = stored.turns;
          stateManager.commitState(conversationId, state);
        }
      }
    }

    if (!state) {
      res.status(404).json({ success: false, error: 'Conversation not found' });
      return;
    }

    res.json({ success: true, conversationId, state, turns });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Failed to get conversation' });
  }
});

aiV2Router.delete('/conversations/:id', async (req: Request, res: Response) => {
  try {
    const { userId } = getAuthenticatedUser(req);
    const deleted = await productionConsultationService.deleteOwnedConversationAsync(req.params.id, userId);

    if (!deleted) {
      res.status(404).json({ success: false, error: 'Conversation not found' });
      return;
    }

    res.json({ success: true, message: 'Conversation deleted' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Failed to delete conversation' });
  }
});
