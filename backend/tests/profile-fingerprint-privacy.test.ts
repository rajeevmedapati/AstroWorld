import { describe, expect, it } from 'vitest';
import * as SharedEngine from '../../shared/index.ts';

describe('shared profile identity surface', () => {
  it('does not export a deterministic fingerprint derived from birth details', () => {
    expect(
      Object.prototype.hasOwnProperty.call(SharedEngine, 'computeProfileFingerprint'),
    ).toBe(false);
  });

  it('preserves the explicit demo-name helper without deriving an identifier', () => {
    expect(SharedEngine.isDemoOrDummyName('Native')).toBe(true);
    expect(SharedEngine.isDemoOrDummyName('AstroWorld Native')).toBe(true);
    expect(SharedEngine.isDemoOrDummyName('A real chart owner')).toBe(false);
  });
});
