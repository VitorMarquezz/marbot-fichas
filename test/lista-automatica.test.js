// A lista de compras se monta sozinha quando o estoque vai acabando.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shoppingLines } from '../src/lib/shopping.js';

const items = [{ kind: 'ing', name: 'Manteiga', unit: 'g', pack: 500, price: 27.5 }];
const stock = (balance, min_qty = 0) => [{ id: 's1', kind: 'ing', name: 'Manteiga', unit: 'g', min_qty, balance }];
const need = (n) => [{ key: 'ing:manteiga', kind: 'ing', name: 'Manteiga', unit: 'g', pack: 500, price: 27.5, need: n, uses: [] }];

test('sem mínimo escolhido, entra na lista com menos de um quarto do pacote', () => {
  assert.equal(shoppingLines([], stock(300), items).length, 0);
  for (const left of [100, 0]) {
    const [l] = shoppingLines([], stock(left), items);
    assert.equal(l.buy, 1);
    assert.equal(l.running, true);
  }
});

test('conta o que as encomendas vão gastar, e o mínimo dela vale mais que o automático', () => {
  assert.equal(shoppingLines(need(200), stock(1000), items)[0].buy, 0);
  assert.equal(shoppingLines(need(900), stock(1000), items)[0].buy, 1); // sobraria só 100 g
  assert.equal(shoppingLines([], stock(100, 50), items).length, 0);
});
