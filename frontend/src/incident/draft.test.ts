import { describe, expect, it } from 'vitest';
import { parseCoords } from './draft';

describe('parseCoords', () => {
  it('reads one or several points', () => {
    expect(parseCoords('18.5613, 73.6944')).toEqual([{ latitude: 18.5613, longitude: 73.6944 }]);
    expect(parseCoords('1,2; 3 4\n-5.5,6')).toHaveLength(3);
  });
  it('rejects anything it cannot read instead of guessing', () => {
    expect(parseCoords('north side')).toBeNull();
    expect(parseCoords('1,2; oops')).toBeNull();
  });
});
