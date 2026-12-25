const NEK_UPGRADE_MODULE = 1311;

function calculateNekUpgradeAdvice({ game, data, item, level, tier, useModule, includeModulePrice, getPrice, now = Date.now() }) {
    const def = item.item;
    const config = game.getItemUpgradeConfig(def);
    const itemId = Number(def.id);
    const baseId = Number(config?.item) || itemId;
    const baseQuantity = Number(config?.item) > 0 ? config.quantity : 1;
    const grade = game.getUpgradeGrade(def);
    const extra = (itemId === 104 ? 2 : 0) +
        (game.event?.[1]?.end_time > now / 1000 ? Number(game.getEvent(1)?.effectValue) || 0 : 0) +
        (game.isPremium() ? 1 : 0);

    function options(current, fallbackCosts) {
        const rules = data.upgrade[current + 1];
        const maxTier = Math.max(0, Math.floor((75 - rules.rate) / 5));
        const result = [];
        for (let t = 0; t <= maxTier; t++) {
            const rate = Math.min(100, (t ? Math.min(75, rules.rate + 5 * t) : rules.rate) + extra);
            const additional = t ? game.getUpgradeMaterials(def, t) : [];
            if (t && !additional.length && !(current === level && t === tier)) continue;
            const materials = new Map([
                [baseId, baseQuantity],
                [1, itemId === 104 ? 1 : game.upgradeGetGold(grade, current + 1)]
            ]);
            for (const material of additional) {
                const qty = config?.ratio < 100
                    ? Math.max(t, Math.floor(material.value * config.ratio / 100))
                    : Number(material.value);
                const id = Number(material.item);
                materials.set(id, (materials.get(id) || 0) + qty);
            }
            const compareModule = (rules.down > 1 && rate < 100) || (current === level && t === tier && useModule);
            for (const mod of compareModule ? [false, true] : [false]) {
                const recipe = new Map(materials);
                if (mod) recipe.set(NEK_UPGRADE_MODULE, 1);
                let cost = 0;
                let estimated = false;
                const missing = [];
                const shortages = [];
                const components = [];
                for (const [id, quantity] of recipe) {
                    if (!quantity) continue;
                    const name = data.items[id]?.name || String(id);
                    const excluded = id === NEK_UPGRADE_MODULE && !includeModulePrice;
                    const price = excluded ? { unit: 0, estimated: false } : getPrice(id);
                    if (price) {
                        cost += price.unit * quantity;
                        estimated ||= price.estimated;
                        components.push({ id, name, quantity, unit: price.unit, estimated: price.estimated, excluded });
                    } else {
                        missing.push(name);
                    }
                    if (current === level) {
                        const reserved = id === itemId && current === 0 && !item.extra ? 1 : 0;
                        const shortage = quantity - Math.max(0, game.getItemQuantity(id, 0, id !== NEK_UPGRADE_MODULE) - reserved);
                        if (shortage > 0) shortages.push({ name, quantity: shortage });
                    }
                }
                const fail = Math.max(0, current - (mod ? Math.min(rules.down, 1) : rules.down));
                const recovery = rate === 100 || fail === current ? 0 : fallbackCosts[current] - fallbackCosts[fail];
                const expected = missing.length || !(rate > 0) || !Number.isFinite(recovery) ? null
                    : (cost + (1 - rate / 100) * recovery) / (rate / 100);
                result.push({ tier: t, mod, rate, fail, cost, recovery, expected, missing, estimated, shortages, components, valid: !t || !!additional.length });
            }
        }
        return result;
    }

    // 每级的最小期望成本含失败后的回升和重试。已计算的低等级成本供后续等级复用。
    const cumulative = [0];
    const previousBest = [];
    const unknown = new Set();
    let currentOptions = [];
    for (let state = 0; state <= level; state++) {
        const candidates = options(state, cumulative);
        for (const candidate of candidates) {
            if (!candidate.valid || (candidate.mod && (data.upgrade[state + 1].down <= 1 || candidate.rate === 100))) continue;
            for (const name of candidate.missing) unknown.add(name);
        }
        const best = candidates.filter(option => option.valid && option.expected != null)
            .sort((a, b) => a.expected - b.expected || Number(a.mod) - Number(b.mod) || a.tier - b.tier)[0];
        if (state === level) currentOptions = candidates;
        else {
            previousBest.push(best);
            cumulative.push(best ? cumulative[state] + best.expected : Infinity);
        }
    }
    const ranked = currentOptions.filter(option => option.valid && option.expected != null)
        .sort((a, b) => a.expected - b.expected || Number(a.mod) - Number(b.mod) || a.tier - b.tier);
    const selected = currentOptions.find(option => option.tier === tier && option.mod === useModule);
    return {
        best: ranked[0],
        available: ranked.find(option => !option.shortages.length),
        selected,
        recoverySteps: selected ? previousBest.slice(selected.fail, level) : [],
        unknown: [...unknown]
    };
}

function createNekUpgradeAdvice(env) {
    const { document, window, enabled, marketEnabled, includeModulePrice, setIncludeModulePrice, ui } = env;
    const cardClass = 'nek-upgrade-advice';
    const frameClass = 'nek-upgrade-advice-frame';
    const duration = 60000;
    const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });
    const money = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
    const prices = new Map();
    let bulkAt = -Infinity;
    let bulkPending = false;
    let pendingRefresh = false;

    function refreshBulk(market) {
        const now = performance.now();
        if (now - bulkAt < duration) return;
        bulkAt = now;
        bulkPending = true;
        const settled = () => {
            bulkPending = false;
            scheduleRender();
        };
        Promise.resolve().then(() => market.ensureBulk()).then(settled, settled);
    }

    function getPrice(market, id) {
        if (id === 1) return { unit: 1, estimated: false };
        const now = performance.now();
        const cached = prices.get(id);
        if (cached && now < cached.next) return cached.price;
        // 全量刷新期间继续显示已有行情。行情缓存为空时等全量返回，再补查缺失物品。
        if (bulkPending && (cached || !env.game()?.marketCacheData?.get(id)?.levels?.[0])) {
            return cached?.price || null;
        }
        const quote = market.quote(id, 0);
        const ask = Number(quote?.sell_price);
        const last = Number(quote?.last_price);
        const price = ask > 0 && Number.isFinite(ask) ? { unit: ask, estimated: false }
            : last > 0 && Number.isFinite(last) ? { unit: last, estimated: true } : null;
        prices.set(id, { price, next: now + (quote ? duration : 15000) });
        return price;
    }

    function releaseTips(container) {
        container.querySelectorAll('[data-advice-price]').forEach(row => row._tooltipCleanup?.());
    }

    function removeCard(frame) {
        releaseTips(frame);
        const details = frame.querySelector(':scope > .upgrade-detailed:not(.' + cardClass + ')');
        if (details) frame.before(details);
        frame.remove();
    }

    function showCard(info, headline, metrics = [], message = '', recommendation = '') {
        let node = info.querySelector('.' + cardClass);
        if (!node) {
            node = document.createElement('aside');
            node.className = 'upgrade-detailed ' + cardClass;
            node.style.cssText = 'box-sizing:border-box;text-align:start;font-size:14px;overflow-wrap:anywhere';
            node.setAttribute('aria-label', '强化建议');
            node.innerHTML = '<div data-advice-header style="display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;' +
                'padding:8px;border-bottom:2px solid rgba(var(--r),var(--g),var(--b),.5)">' +
                '<strong data-advice-title></strong>' +
                '<label class="slider-container" style="display:flex;align-items:center;gap:6px;margin-left:auto;font-size:12px;cursor:pointer">' +
                '<span>计入作弊模块价格</span><span class="toggle-switch">' +
                '<input type="checkbox" data-module-price><span class="toggle-slider"></span>' +
                '</span></label></div><div data-advice-recommendation style="padding:8px 8px 0;font-weight:600" hidden></div>' +
                '<div data-advice-content style="padding:4px 8px 8px"></div>';
            node.querySelector('[data-module-price]').addEventListener('change', event => {
                setIncludeModulePrice(event.currentTarget.checked);
                decorate();
            });
            const frame = document.createElement('div');
            frame.className = frameClass;
            frame.style.cssText = 'display:grid;gap:12px';
            const details = info.querySelector(':scope > .upgrade-detailed');
            if (details) {
                details.before(frame);
                frame.append(details);
                node.style.contain = 'inline-size';
            } else {
                info.append(frame);
                node.style.width = 'min(324px,calc(100vw - 24px))';
            }
            frame.append(node);
        }
        node.querySelector('[data-module-price]').checked = includeModulePrice();
        const heading = node.querySelector('[data-advice-title]');
        if (heading.textContent !== headline) heading.textContent = headline;
        const advice = node.querySelector('[data-advice-recommendation]');
        if (advice.textContent !== recommendation) advice.textContent = recommendation;
        if (advice.hidden === Boolean(recommendation)) advice.hidden = !recommendation;
        const content = node.querySelector('[data-advice-content]');
        if (message) {
            releaseTips(content);
            if (content.textContent !== message) content.textContent = message;
            return;
        }
        if (!content.children.length && content.textContent) content.textContent = '';
        for (const metric of metrics) {
            const current = content.querySelector('[data-advice-price="' + metric.key + '"]');
            const signature = JSON.stringify(metric);
            if (current?.dataset.priceDetails === signature) continue;
            const row = document.createElement('div');
            row.dataset.advicePrice = metric.key;
            row.dataset.priceDetails = signature;
            row.className = 'alchemy-detail-item';
            row.style.cssText = 'justify-content:space-between;cursor:help';
            row.tabIndex = 0;
            const label = document.createElement('span');
            label.textContent = metric.label;
            const value = document.createElement('span');
            value.className = 'alchemy-detail-container-value';
            value.style.whiteSpace = 'nowrap';
            value.textContent = metric.value;
            row.append(label, value);
            if (current) {
                current._tooltipCleanup?.();
                current.replaceWith(row);
            } else {
                content.append(row);
            }
            const tip = document.createElement('div');
            tip.style.cssText = 'max-width:360px;white-space:normal;overflow-wrap:anywhere';
            for (const line of metric.lines) {
                const text = document.createElement('div');
                text.textContent = line;
                tip.append(text);
            }
            ui().bindTooltip(row, { name: metric.label, text: tip.outerHTML });
            row.addEventListener('focus', () => row.dispatchEvent(new MouseEvent('mouseenter')));
            row.addEventListener('blur', () => row.dispatchEvent(new MouseEvent('mouseleave')));
            if (row.matches(':hover')) row.dispatchEvent(new MouseEvent('mouseenter'));
        }
    }

    function decorate() {
        const panel = document.querySelector('.upgrade-page .upgrade-tab-panel');
        const info = panel?.querySelector('.upgrade-info');
        const selector = panel?.querySelector('.upgrade-selector .item');
        const selection = selector?._itemTooltipState;
        const item = selection?.param?.item;
        const def = selection?.itemDef;
        if (!info || panel.style.display === 'none' ||
            !enabled()) {
            const card = info?.querySelector('.' + cardClass);
            if (card) removeCard(card.parentElement);
            return;
        }
        if (!selector) {
            showCard(info, '强化建议', [], '选择装备后查看成本测算。');
            return;
        }
        const game = env.game();
        const data = env.data();
        if (!item || !def || !game || !data?.upgrade || typeof ui()?.bindTooltip !== 'function') return;
        const level = Number(info.querySelector('.upgrade-info-level .current')?.textContent);
        if (!Number.isInteger(level) || level < 0 || Number(item.enhancement) !== level) return;
        if (level >= data.upgrade.length - 1) {
            showCard(info, '强化建议', [], '已达到最高强化等级。');
            return;
        }
        const market = window.__NEK_MARKET__;
        if (!market || !marketEnabled()) {
            showCard(info, '强化建议', [], '开启小助手的「自动获取展示市场行情」后可计算材料成本。');
            return;
        }
        refreshBulk(market);
        const tier = Number(info.querySelector('.tier-range')?.value) || 0;
        const useModule = Number(info.querySelector('.upgrade-options .item-selector .item')?._itemTooltipState?.itemDef?.id) === NEK_UPGRADE_MODULE;
        const { best, available, selected, unknown, recoverySteps } =
            calculateNekUpgradeAdvice({
                game, data, item: { ...item, item: def }, level, tier, useModule,
                includeModulePrice: includeModulePrice(), getPrice: id => getPrice(market, id)
            });
        const heading = '强化建议 · +' + level + ' → +' + (level + 1);
        const label = option => (option.mod ? '加作弊模块' : '不加作弊模块') + ' · ' +
            (option.tier ? '追加 ' + option.tier + ' 档' : '不追加材料');
        const cash = amount => money.format(amount) + ' 喵点';

        function priceDetails(option) {
            if (!option) return ['等待材料行情，暂无法计算。'];
            const lines = [label(option)];
            for (const component of option.components) {
                if (component.excluded) {
                    lines.push(component.name + ' ×' + format.format(component.quantity) + '，价格未计入。');
                } else if (component.id === 1) {
                    lines.push('喵点费用 ' + cash(component.quantity));
                } else {
                    lines.push(component.name + ' ' + format.format(component.quantity) + ' × ' + money.format(component.unit) +
                        ' = ' + cash(component.quantity * component.unit) + (component.estimated ? '（最近成交）' : ''));
                }
            }
            if (option.missing.length) lines.push('缺报价 ' + option.missing.join('、') + '。');
            else lines.push('合计 ' + cash(option.cost));
            if (option.shortages.length) lines.push('本次缺少 ' + option.shortages.map(({ name, quantity }) => name + ' ×' + format.format(quantity)).join('、') + '。');
            return lines;
        }

        const recommendationNotes = [];
        if (unknown.length) recommendationNotes.push('仅比较已报价方案。缺报价 ' + unknown.join('、') + '。');
        if (best?.shortages.length && available) {
            recommendationNotes.push('现有库存可选 ' + label(available) + '，达标期望 ' + cash(available.expected) + '。');
        }
        const expectedLines = [];
        if (selected?.expected != null) {
            expectedLines.push(label(selected));
            if (selected.recovery > 0) {
                const terms = recoverySteps.map((step, index) => '升到 +' + (selected.fail + index + 1) +
                    ' 的期望 ' + money.format(step.expected));
                expectedLines.push('回升成本 = ' + terms.join(' + ') + ' = ' + cash(selected.recovery));
            } else {
                expectedLines.push('回升成本 = 0 喵点');
            }
            const p = selected.rate / 100;
            const factor = value => Number(value.toFixed(6)).toString();
            expectedLines.push('（当前价格 + 失败概率 × 回升成本）÷ 成功概率');
            expectedLines.push('(' + money.format(selected.cost) + ' + ' + factor(1 - p) + ' × ' +
                money.format(selected.recovery) + ') ÷ ' + factor(p) + ' ≈ ' + cash(selected.expected));
            if (selected.estimated || recoverySteps.some(step => step?.estimated)) {
                expectedLines.push('部分材料按最近成交价估算。');
            }
            if (selected.recovery > 0 && unknown.length) {
                expectedLines.push('回升成本根据已有报价估算。缺报价 ' + unknown.join('、') + '。');
            }
        } else {
            expectedLines.push('当前方案缺少测算所需的数据。');
            const missing = selected?.missing.length ? selected.missing : unknown;
            if (missing.length) expectedLines.push('缺报价 ' + missing.join('、') + '。');
        }
        const recommendation = best ? (unknown.length ? '已报价方案中最省 · ' : '建议 · ') + label(best) : '';
        showCard(info, heading, [
            { key: 'recommended', label: '推荐价格', value: best ? cash(best.cost) : '—',
                lines: [...priceDetails(best), ...recommendationNotes] },
            { key: 'current', label: '当前价格', value: selected && !selected.missing.length ? cash(selected.cost) : '—',
                lines: priceDetails(selected) },
            { key: 'expected', label: '达标期望', value: selected?.expected != null ? cash(selected.expected) : '—',
                lines: expectedLines }
        ], '', recommendation);
    }

    function scheduleRender() {
        if (pendingRefresh) return;
        pendingRefresh = true;
        queueMicrotask(() => {
            pendingRefresh = false;
            decorate();
        });
    }

    function onQuote(event) {
        const id = Number(event.detail?.id);
        if (id) prices.delete(id);
        else prices.clear();
        scheduleRender();
    }

    function onInput(event) {
        if (event.target.matches('.upgrade-info .tier-range')) decorate();
    }

    document.addEventListener('input', onInput);
    document.addEventListener('click', event => {
        if (event.target.closest('.upgrade-page .upgrade-tabs .page-tab-item')) scheduleRender();
    });
    document.addEventListener('nek-market-quote-updated', onQuote);
    // 行情刷新仅在强化页已选装备且建议开启时发生。
    window.setInterval(decorate, 15000);
    return { decorate };
}

// CommonJS test exports
if (typeof module !== 'undefined') module.exports = { calculateNekUpgradeAdvice };
