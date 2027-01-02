import { describe, expect, it } from 'vitest';
import { releaseVersionProblem } from './releaseVersion.ts';

describe('the version of a release', () => {
  it('is accepted when the server has it too', () => {
    expect(releaseVersionProblem('0.9.0', '0.9.0')).toBeUndefined();
  });

  it('is refused when the server was already raised, as for 0.8.0', () => {
    expect(releaseVersionProblem('0.8.0', '0.9.0')).toContain('release 0.8.0 with a Claude Desktop extension marked 0.9.0');
  });

  it('is refused when the server is behind', () => {
    expect(releaseVersionProblem('0.10.0', '0.9.1')).toContain('release 0.10.0 with a Claude Desktop extension marked 0.9.1');
  });
});
