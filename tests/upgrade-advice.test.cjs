const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calculateNekUpgradeAdvice } = require('../src/upgrade-advice.js');

function evaluate(overrides = {}, quotes = { 21: 90, 22: 25, 1311: 80 }) {
    const guaranteed = { rate: 100, down: 0 };
    return calculateNekUpgradeAdvice({
        game: {
            event: [],
            getItemUpgradeConfig: () => ({ item: 21, quantity: 1, ratio: 100 }),
            getUpgradeGrade: () => 60,
            upgradeGetGold: () => 10,
            getUpgradeMaterials: (_, tier) => [{ item: 22, value: 2 ** (tier - 1) }],
            getItemQuantity: () => 100,
            isPremium: () => false
        },
        data: {
            items: { 1: { name: '喵点' }, 21: { name: '基础件' }, 22: { name: '追加材料' }, 1311: { name: '作弊模块' } },
            upgrade: [null, guaranteed, guaranteed, guaranteed, { rate: 50, down: 2 }]
        },
        item: { item: { id: 23 } },
        level: 3,
        tier: 0,
        useModule: false,
        includeModulePrice: false,
        getPrice: id => id === 1 ? { unit: 1 } : quotes[id] ? { unit: quotes[id] } : null,
        ...overrides
    });
}

test('达标期望跟随当前档位和模块，推荐独立比较掉级后的回升花费', () => {
    const plain = evaluate();
    const tierTwo = evaluate({ tier: 2 });
    const protectedAttempt = evaluate({ useModule: true });
    assert.equal(plain.selected.cost, 100);
    assert.equal(plain.selected.expected, 400);
    assert.equal(tierTwo.selected.cost, 150);
    assert.ok(Math.abs(tierTwo.selected.expected - 230 / 0.6) < 1e-9);
    assert.equal(protectedAttempt.selected.cost, 100);
    assert.equal(protectedAttempt.selected.expected, 300);
    assert.deepEqual(plain.recoverySteps.map(step => step.expected), [100, 100]);
    assert.deepEqual(protectedAttempt.recoverySteps.map(step => step.expected), [100]);
    for (const result of [plain, tierTwo, protectedAttempt]) {
        assert.equal(result.best.mod, true);
        assert.equal(result.best.tier, 0);
    }
});

test('作弊模块价格仅在开启后参与当前成本和推荐', () => {
    const included = evaluate({ useModule: true, includeModulePrice: true });
    assert.equal(included.selected.cost, 180);
    assert.equal(included.selected.expected, 460);
    assert.equal(included.best.mod, false);
    assert.equal(included.best.tier, 2);

    const partialQuotes = { 21: 90, 22: 25 };
    const excluded = evaluate({ useModule: true }, partialQuotes);
    const unpriced = evaluate({ useModule: true, includeModulePrice: true }, partialQuotes);
    assert.deepEqual(excluded.selected.missing, []);
    assert.equal(excluded.selected.expected, 300);
    assert.deepEqual(unpriced.selected.missing, ['作弊模块']);
    assert.equal(unpriced.selected.expected, null);
    assert.equal(unpriced.best.mod, false);
});
