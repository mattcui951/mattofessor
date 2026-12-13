import { describe, expect, it } from 'vitest';
import { parseRich, plainRich } from '../richtext';

const text = (lines: ReturnType<typeof parseRich>) => lines.map((l) => l.map((s) => s.text).join(''));

describe('parseRich', () => {
  it('reads a Data Dragon item description', () => {
    const d =
      '<mainText><stats><attention>65</attention> 攻击力<br><attention>25%</attention> 暴击几率</stats><br><br><passive>完美</passive><br>你的暴击伤害提升<attention>40%</attention>。</mainText><br>';
    const lines = parseRich(d);
    expect(text(lines)).toEqual(['65 攻击力', '25% 暴击几率', '', '完美', '你的暴击伤害提升40%。']);
    expect(lines[0][0]).toEqual({ text: '65', tone: 'key', dim: false });
    expect(lines[0][1].tone).toBe('stat');
    expect(lines[3][0].tone).toBe('title');
  });

  it('keeps tones of augment tooltips and dims the rules', () => {
    const lines = parseRich('Deals <magicDamage>50 - 175 magic damage</magicDamage>.<br><br><rules>Stacks <keyword>fall</keyword> off.');
    expect(text(lines)).toEqual(['Deals 50 - 175 magic damage.', '', 'Stacks fall off.']);
    expect(lines[0][1]).toEqual({ text: '50 - 175 magic damage', tone: 'magic', dim: false });
    expect(lines[2].every((s) => s.dim)).toBe(true);
    expect(lines[2][1].tone).toBe('key');
  });

  it('never keeps markup, entities or empty lines', () => {
    const lines = parseRich("<br><font color='#F0C200'>任务：</font>&nbsp;击杀<br><br><br><li>一<li>二<br>");
    expect(text(lines)).toEqual(['任务： 击杀', '', '一', '二']);
    expect(text(parseRich(''))).toEqual([]);
    expect(text(parseRich('a <script>x</script> b'))).toEqual(['a x b']);
  });

  it('turns %i:scaleAP% icons into stat segments and tftbold into the key tone', () => {
    const lines = parseRich('<row>(2) 12% %i:scaleAP%，<tftbold>法师</tftbold>获得25% %i:scaleAD%</row><br><br>x%i:unknownIcon%y');
    expect(text(lines)).toEqual(['(2) 12% AP，法师获得25% AD', '', 'xy']);
    expect(lines[0].filter((s) => s.stat).map((s) => [s.stat, s.text, s.tone])).toEqual([
      ['ap', 'AP', 'ap'],
      ['ad', 'AD', 'ad'],
    ]);
    expect(lines[0].find((s) => s.text === '法师')?.tone).toBe('key');
    expect(JSON.stringify(lines)).not.toContain('%i:');
  });
});

describe('plainRich', () => {
  it('joins the lines of a markup', () => {
    expect(plainRich('Gain 24 gold.<br><br><tftbold>Next</tftbold> %i:scaleAP% up')).toBe('Gain 24 gold. Next AP up');
    expect(plainRich('')).toBe('');
  });
});
