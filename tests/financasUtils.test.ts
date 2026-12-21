import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../src/modules/financas/api.ts';
import {
  addMonthsSafe,
  buildSafeDate,
  buildUpdatedFutureTransactions,
  findSeriesContext,
  formatTransactionName,
  groupRecurringAndInstallmentTransactions,
  parseTransactionName,
} from '../src/modules/financas/financeUtils.ts';

test('buildSafeDate e addMonthsSafe lidam corretamente com dias 29/30/31 em meses curtos', () => {
  assert.equal(buildSafeDate('2026-02', 31), '2026-02-28');
  assert.equal(buildSafeDate('2024-02', 31), '2024-02-29'); // ano bissexto
  assert.equal(addMonthsSafe('2026-01-31', 1, 31), '2026-02-28');
  assert.equal(addMonthsSafe('2026-01-31', 2, 31), '2026-03-31');
});

test('parseTransactionName e formatTransactionName preservam tags [IR], [AC] e sufixo (X/Y)', () => {
  const parsed = parseTransactionName('[IR] [AC] Plano de Saúde');
  assert.equal(parsed.isIR, true);
  assert.equal(parsed.isAC, true);
  assert.equal(parsed.baseName, 'Plano de Saúde');
  assert.equal(parsed.hasInstallmentSuffix, false);

  const inst = parseTransactionName('[IR] Notebook (2/10)');
  assert.equal(inst.isIR, true);
  assert.equal(inst.isAC, false);
  assert.equal(inst.baseName, 'Notebook');
  assert.equal(inst.installmentCurrent, 2);
  assert.equal(inst.installmentTotal, 10);

  assert.equal(
    formatTransactionName({
      baseName: 'Notebook',
      isIR: true,
      installmentCurrent: 3,
      installmentTotal: 10,
    }),
    '[IR] Notebook (3/10)'
  );
});

test('groupRecurringAndInstallmentTransactions inclui parcelamentos, recorrências (qualquer cartão/Pix), fixos [AC] e entradas', () => {
  const txs: Transaction[] = [
    // Parcelamento cartão
    { id: 'p1', type: 'saida', date: '2026-01-10', name: 'Celular (1/3)', amount: 500, category: 'Outro', paymentMethod: 'Inter', pending: false },
    { id: 'p2', type: 'saida', date: '2026-02-10', name: 'Celular (2/3)', amount: 500, category: 'Outro', paymentMethod: 'Inter', pending: true },
    { id: 'p3', type: 'saida', date: '2026-03-10', name: 'Celular (3/3)', amount: 500, category: 'Outro', paymentMethod: 'Inter', pending: true },
    // Fixo [AC] saída no cartão
    { id: 'f1', type: 'saida', date: '2026-01-05', name: '[AC] Netflix', amount: 55.9, category: 'Lazer', paymentMethod: 'Inter', pending: false },
    { id: 'f2', type: 'saida', date: '2026-02-05', name: '[AC] Netflix', amount: 55.9, category: 'Lazer', paymentMethod: 'Inter', pending: true },
    // Recorrência implícita no cartão (não Pix)
    { id: 'r1', type: 'saida', date: '2026-01-15', name: 'Academia', amount: 120, category: 'Esporte', paymentMethod: 'Banrisul', pending: false },
    { id: 'r2', type: 'saida', date: '2026-02-15', name: 'Academia', amount: 130, category: 'Esporte', paymentMethod: 'Banrisul', pending: true },
    // Entrada fixa [AC]
    { id: 'e1', type: 'entrada', date: '2026-01-05', name: '[AC] Salário', amount: 5000, category: 'Trabalho', pending: false },
    { id: 'e2', type: 'entrada', date: '2026-02-05', name: '[AC] Salário', amount: 5000, category: 'Trabalho', pending: true },
    // Gasto avulso único (não deve entrar)
    { id: 's1', type: 'saida', date: '2026-01-20', name: 'Padaria', amount: 25, category: 'Alimentação', paymentMethod: 'Pix / Dinheiro', pending: false },
  ];

  const groups = groupRecurringAndInstallmentTransactions(txs);
  const names = groups.map(g => `${g.txType}:${g.seriesKind}:${g.baseName}`).sort();

  assert.deepEqual(names, [
    'entrada:fixo:Salário',
    'saida:fixo:Netflix',
    'saida:parcelamento:Celular',
    'saida:recorrencia:Academia',
  ]);
});

test('findSeriesContext e buildUpdatedFutureTransactions propagam alterações apenas para lançamentos futuros preservando sufixo e pending individual', () => {
  const txs: Transaction[] = [
    { id: '1', type: 'saida', date: '2026-01-10', name: 'Curso (1/3)', amount: 200, category: 'Educação', paymentMethod: 'Inter', pending: false },
    { id: '2', type: 'saida', date: '2026-02-10', name: 'Curso (2/3)', amount: 200, category: 'Educação', paymentMethod: 'Inter', pending: false },
    { id: '3', type: 'saida', date: '2026-03-10', name: 'Curso (3/3)', amount: 200, category: 'Educação', paymentMethod: 'Inter', pending: true },
  ];

  const ctx = findSeriesContext(txs[1], txs);
  assert.ok(ctx);
  assert.equal(ctx.kind, 'parcelamento');
  assert.equal(ctx.futureItems.length, 1);
  assert.equal(ctx.futureItems[0].id, '3');

  const updatedTarget: Transaction = {
    ...txs[1],
    name: '[IR] Curso Avançado (2/3)',
    amount: 250,
    date: '2026-02-15',
    pending: false,
  };

  const updatedFutures = buildUpdatedFutureTransactions({
    originalTarget: txs[1],
    updatedTarget,
    futureItems: ctx.futureItems,
  });

  assert.equal(updatedFutures.length, 1);
  assert.equal(updatedFutures[0].id, '3');
  assert.equal(updatedFutures[0].name, '[IR] Curso Avançado (3/3)');
  assert.equal(updatedFutures[0].amount, 250);
  assert.equal(updatedFutures[0].date, '2026-03-15');
  assert.equal(updatedFutures[0].pending, true); // preservou o pending individual do futuro
});
