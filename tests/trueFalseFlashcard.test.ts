import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatTrueFalseBack, parseTrueFalseBack } from '../src/modules/estudos/utils/trueFalseFlashcard.ts';

describe('trueFalseFlashcard helpers', () => {
  it('formats and parses CERTO without explanation', () => {
    const formatted = formatTrueFalseBack('CERTO');
    assert.equal(formatted, 'CERTO');
    assert.deepEqual(parseTrueFalseBack(formatted), {
      answer: 'CERTO',
      explanation: '',
    });
  });

  it('formats and parses ERRADO with multiline explanation', () => {
    const formatted = formatTrueFalseBack('ERRADO', '  Art. 109, VI da CF/88.\nSegunda linha.  ');
    assert.equal(formatted, 'ERRADO\nArt. 109, VI da CF/88.\nSegunda linha.');
    assert.deepEqual(parseTrueFalseBack(formatted), {
      answer: 'ERRADO',
      explanation: 'Art. 109, VI da CF/88.\nSegunda linha.',
    });
  });

  it('parses legacy or manually typed prefix variants', () => {
    assert.deepEqual(parseTrueFalseBack('errado — justificativa'), {
      answer: 'ERRADO',
      explanation: 'justificativa',
    });
  });
});
