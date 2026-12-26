const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const file = path.join(root, '银河猫娘放置小助手.user.js');
const version = '1.61.2';
const original = fs.readFileSync(file, 'utf8');
const newline = original.includes('\r\n') ? '\r\n' : '\n';
let script = original.replace(/\r\n/g, '\n');
const source = ['enhancements.js', 'upgrade-advice.js'].map(name =>
    fs.readFileSync(path.join(root, 'src', name), 'utf8').replace(/\r\n/g, '\n').split('// CommonJS test exports')[0].trim()
).join('\n\n');
const start = '        // NEK_ENHANCEMENTS_START';
const end = '        // NEK_ENHANCEMENTS_END';
const block = start + '\n' + source.split('\n').map(l => l.trim() ? '        ' + l : '').join('\n') + '\n' +
    `        const nekEnhancements = createNekEnhancements({
            game: () => typeof game !== 'undefined' ? game : null,
            ui: () => typeof UI !== 'undefined' ? UI : null,
            msg: () => typeof MSG !== 'undefined' ? MSG : null,
            data: () => typeof Data !== 'undefined' ? Data : null,
            cookingChestDivisor: typeof CHEST_TIME_DIVISOR_COOKING !== 'undefined' ? CHEST_TIME_DIVISOR_COOKING : 21600,
            enabled: isEnabled, costEnabled: isCostEnabled, identifyAction, document, window,
            // 开局发包闸门：静默期内抑制研究/任务自动发包，复用游戏原生握手回包
            bootGate: () => !!(window.__NEK_BOOT_GATE__ && window.__NEK_BOOT_GATE__.quiet()),
            // low=账本自动补记：静默写入 + 合并到较长窗口后的一次上传，避免连续生产刷屏。
            cloudMarkLow: () => { try { cloud.markDirty(true); } catch (e) { /* 忽略 */ } },
            storage: { getItem: k => localStorage.getItem(k), setItem: (k, v, silent) => { localStorage.setItem(k, v); if (!silent && ((k.indexOf('nek_enhancements_v1:') === 0 && k.indexOf(':lease') === -1) || k.indexOf('nek_cost_items_v1:') === 0 || k.indexOf('nek_warehouse_cost_v1:') === 0 || k.indexOf('nek_inventory_ledger_v1:') === 0 || k === 'nek_stock_buffer_percentage')) cloudMark(); }, removeItem: k => localStorage.removeItem(k) }
        });
        const upgradeAdvice = createNekUpgradeAdvice({
            game: () => typeof game !== 'undefined' ? game : null,
            ui: () => typeof UI !== 'undefined' ? UI : null,
            data: () => typeof Data !== 'undefined' ? Data : null,
            enabled: () => isEnabled() && isUpgradeAdviceEnabled(),
            marketEnabled: isMarketEnabled, includeModulePrice: isUpgradeModulePriceEnabled,
            setIncludeModulePrice: setUpgradeModulePriceEnabled, document, window
        });\n` + end;
const from = script.indexOf(start), to = script.indexOf(end);
if (from < 0 || to <= from || from !== script.lastIndexOf(start) || to !== script.lastIndexOf(end)) {
    throw new Error('Expected one ordered pair of enhancement markers; install file was not changed.');
}
script = script.slice(0, from) + block + script.slice(to + end.length);
if (!script.includes('function () { nekEnhancements.decorate(); }')) {
    script = script.replace('function () { decorateMarketMarkers(); }', 'function () { decorateMarketMarkers(); },\n                    function () { nekEnhancements.decorate(); }');
}
if (!/nekEnhancements\.init\(\);/.test(script)) script = script.replace('        initHarvest();   // 启动自动收菜', '        nekEnhancements.init();\n        initHarvest();   // 启动自动收菜');
script = script.replace(/(\/\/ @version\s+)\S+/, (_, prefix) => prefix + version)
    .replace(/const CURRENT_VERSION = '[^']+';/, "const CURRENT_VERSION = '" + version + "';")
    // 整行替换：任何以 // @description 开头直到行尾的内容都替换掉，避免每次 build 在尾部累积旧段落。
    .replace(/(\/\/ @description)[^\r\n]*/, (_, prefix) =>
        prefix + '  v' + version + '：修复行动结算刷新详情时经验效率和升级计算模块反复重载，保留输入、计算结果和焦点。' +
        'v1.61.1——统一市场行情读取，单品请求至少间隔 2 秒，确认缺价后停止重复查询。' +
        'v1.61.0——新增强化建议，按市场行情和失败回升成本推荐追加材料与作弊模块，实时显示当前价格和达标期望。v1.60.4——设置页「显示自动兑换按钮」关闭时隐藏按钮并强制按钮 OFF（停用自动兑换）；打开后按钮显示为 OFF，可由按钮切换 ON/OFF。隐藏状态下即便云端残留 enabled 也按 OFF 处理并在同步应用时规范化。v1.60.3——自动兑换周期改为 600 秒（10 分钟）、进度覆盖改为与自动收菜同款两段循环（紫 rgba(168, 70, 240, 0.9) → 黄底重置）；OFF→ON 保留数量浮窗自动关闭改为 5 秒倒计时，确定按钮在左并显示「确定（X秒）」、取消按钮在右，输入框获得焦点或开始输入后停表（弹窗不自动聚焦）。v1.60.1——自动兑换按钮整合保留数量入口——移除独立「保留N」按钮，按钮由 OFF 切换到 ON 时弹出保留数量浮窗，浮窗关闭后才开始检查，按钮 ON 黄底、OFF 米灰底。v1.60.0——自动兑换（伪造的核心 → 匿名通行证）——队列进度条下方新增「自动兑换：ON/OFF」按钮：开启后每 60 秒检查一次，按 Data.shop 兑换条目（100 伪造的核心 → 1 匿名通行证）实时计算可兑换份数并复用游戏原生 buy_item 批量协议兑换，只兑换超过保留数量的部分。v1.59.9——新增开局静默提示——脚本注入后复用游戏原生顶栏通知展示「小助手已启用，防断流静默中，5秒后开始处理队列信息」，固定文案展示 5 秒、不做倒计时，等通知组件就绪后只显示一次。v1.59.8——新增开局发包闸门——进入游戏瞬间服务端按连接级限速、原生握手与回包连锁（auth/init_character_data/get_chat/research_info/get_loans）密集发包，脚本自动模块同时首轮最易撞线断连；现在脚本注入起 5 秒静默期内抑制研究/任务自动发包并复用游戏原生回包（不再重复查 research_info/init_character_data），收菜首轮错峰到 10 秒、钓鱼首轮错峰到 15 秒。v1.59.7——自动收菜收获发包基础间隔由 450ms 提升到 500ms——服务端新增连接级限速（短时间重复发包会断连），不同星球/同星球各农田的相邻收获请求统一按 500ms 串行发送，进一步降低断连风险。v1.59.6——自动收菜收到服务端「作物尚未成熟」（plant_not_ready）时自动刷新一次种植数据（plant_get_data）并短时暂停收菜，修复本地快照过期导致成熟误判、错误反复弹窗只能手动刷新页面的问题；5 秒刷新节流 + 8 秒冷却防止批量连错重复刷新。v1.59.5——研究项目旁的「开始研究/加入队列」与「加入研究队列」合并为一个按钮——游戏队列未满时点它直接走原生确认弹窗加入队列；队列已满时改为暂存到小助手队列，空出后自动补入。v1.59.4——适配游戏新增的原生研究队列——开研改用 research_queue_add 按游戏队列空位逐条补入（材料加入游戏队列时由游戏扣除，可在游戏内移出退材料），排队项与待确认项计入后续层级计费；到期先 research_status 推进队列再由 research_finish 一次结算 pending；研究队列不再受 100 项上限阻塞在开研环节。v1.59.3——自动收菜改为复用游戏原生「全部收获」批量协议——每个农田只发一条 plant_harvest（不传 plot_index），服务端一次收完该农田所有成熟地块并自动跳过锁定地块，从根源上避免逐地块请求触发 request_too_frequent 限速；多个农田仍串行间隔发送并保留限速退避。v1.59.2——自动收菜改串行队列间隔发送（450ms 起），命中限速后退避 15 秒并自适应加大间隔，5 分钟无触发自动恢复。v1.59.1——适配游戏 v1205 更新，服务端 error 对象回包摊平成可读文案；自动收菜补齐新版种植状态字段并兼容数组/对象地块，成熟判断按 mature_at/growth_progress 双口径；收获成果数量只累加有限数值。v1.59.0——采集/生产/烹饪/炼金共用经验效率、目标等级计算与快捷按钮组件，删除重复实现；满级隐藏计算模块与升级次数按钮，保留背包可执行次数按钮。v1.58.9——修复从物品菜单「库存核算」加入账本时未弹出原料提示浮窗——该入口与「选择物品」浮层统一提示直接生产原料并支持一键加入。v1.58.8——库存核算物品名复用游戏原生悬浮说明与点击菜单，三角独立热区扩大；单价浮窗中间按钮改「清空」——仅清单价数据、保留批次与预警；加入核算后浮窗提示直接生产原料并支持一键加入；云同步二选一改用游戏内浮窗替代系统弹窗。v1.58.7——生产回包 remove 按背包堆叠 ID 反查真实用料——替换食材/多倍行动不再误用配方原物品或把堆叠 ID 当物品 ID；记账时机与差额口径不变。v1.58.6——移植远端逐层补货计划——库存核算页新增「查看补货计划」，按双阈值汇总预警物品，递归展开配方并合并建议采购/计划生产/需自行获取数量。v1.58.5——修正手动价语义——仅生产成品手动录入的综合单价锁定，生产消耗批次的手动价参与上游价重算。v1.58.4——成品综合单价悬浮显示完整价格计算公式；预警浮窗拆为数值与当日峰值百分比双条件，均为 0 关闭。v1.58.3——生产成品改为一个队列一条批次，材料跨种类/跨批次成本合计后除以总产出得综合单价；旧拆分批次自动合并；缺报价与补录重算按队列生效。v1.58.2——库存核算新增清空数据按钮、移除物品无需二次确认；缺报价与补录重算支持历史批次（按同队列消耗反推来源）。v1.58.1——库存核算不再自动纳入新进仓库物品；生产成品按 FIFO 来源批次拆分单价，缺价显示「XX物品缺报价」并在补录后自动重算，手动录入价优先。v1.58.0——修复生产账本补记反复触发云同步（低优先级合并 + 相同内容不重复上传）；库存核算标签前置并修复物品详情跳转；展开斑马纹悬浮查看批次细节；物品列收窄一半、预警列后加删除按钮；队列按钮行新增库存提醒按钮。v1.57.0——新增库存核算页（成本核算页第二标签）——按「初始库存（仓库无货填0）+ 借贷流水」记账，批次明细逐列对齐、初始库存置顶、借/贷方向标注、预警列显示实时比例，市场分类筛选+搜索选物品，市场交易与历史记录标记式校验，流水保留最近200条并纳入云同步；物品菜单「库存成本」改为「库存核算」跳转。v1.56.0——修复部分成交收购单的库存成本——结算项自带 side/price，改为直接按结算项的求购单价核算（side=2 入库、item=1 金币找零排除），分批成交分别点领取各自按该批成交价入库加权，不再依赖订单列表。v1.55.0——挂单收购物品后库存成本不更新修复：挂单成交先进结算池、领取才入库，领取时按结算 order_id 从订单取真实成交价，入库回包按该价加权（本地有库存但未录成本时直接采用成交价）；移除挂单回包误清空暂存单价与 120 秒过期限制。v1.54.0——成本核算材料树复用游戏原生交互——悬浮材料名显示物品文字说明、点击弹出原生物品菜单（含查看辞典/兑换/库存成本）；成本核算清单与库存成本数据的写入纳入云同步标记（增改条目、录入/清空库存成本、市场买入加权后立即触发上传），不再依赖其他操作顺带上传。v1.53.0——成本核算卡片展开标题左侧加三角指示（展开后旋转）；市场详情只对生产/烹饪成品显示「精算」按钮；成本核算（侧栏入口+精算）改为独立设置开关并纳入云同步；烹饪/生产/采集列表优化、点金辅助、农业辅助五项合并为设置页「生产采集界面优化」一个开关。v1.52.0——库存成本输入限两位小数；小计括号差额为 +0 时不显示；成本核算清单与库存成本纳入云同步（整份覆盖、归一化比对）；云同步改为连续 3 条修改或停止修改 5 秒后上传，云端旧脚本无法本地覆盖的字段暂存并在上传时原样带回。v1.51.0——成本核算卡片改为「直接买入材料」「从基础原料制作」两个可展开块——前者仅列一层直接材料、含库存成本列与按出售/收购小计的括号差额（正数绿字、负数红字），后者列完整逐层树、无库存成本列与括号；展开状态跨重绘保留。v1.50.0——修复小计括号差额：中间产物自身录有库存成本时按它核算，不再误展开子节点显示 +0；成本核算页改为复用主脚本行情 API（含 v1.44.4 单物品强刷修复），缺报价材料恢复行情后自动重绘，不再另拉全量快照自造取数。v1.49.0——修复替换食材按钮尺寸（不再覆盖原生 .btn 字号/内边距）；「仓库成本」改名「库存成本」，录入浮窗改确定/清空/取消三按钮；悬停物品行情新增库存成本行；成本表用量并入材料列（x数字）、第二列改库存成本，最终小计括号显示市场小计−库存合计差额。v1.48.0——物品菜单新增彩色像素图标「仓库成本」（背包无该物品时隐藏，录入浮窗默认填左一价，确定保存、点外部关闭），市场买入后按库存与成交价加权更新本地成本；替换食材按钮与删除按钮等高；面包等战斗掉落物改标「战斗掉落」。v1.47.1——修复成本核算侧栏图标显示样式差异、精算按钮样式，选择浮层筛选点击消失与图标重叠（全部档不显示第二层），采集/掉落类食材误标「配方不可用」，替换食材改用游戏原生选择界面。v1.47.0——成本核算界面改炼金式两层筛选图标网格（全部/生产/烹饪各四分支）；侧栏入口换趋势图表图标；市场详情收藏旁新增「精算」按钮一键加入/剔除清单；成本核算支持烹饪配方与「食材重构」替代食材（研究 126 解锁后显示替换按钮）。v1.46.2——修复全量市场快照漏物品（如无卖单的松露意面）时误判「暂无市场行情」——缺底数先走单物品强刷确认，失败延时重试，快照到达后恢复同物品其他等级。v1.46.1——统一成本核算入口的侧栏文字样式，并换用表格图标。v1.46.0——成本核算支持自选清单与宽屏双列。v1.45.2——收紧成本表，材料用量与双侧报价分列对齐。v1.45.1——修复成本核算页展开长配方后无法滚动的问题。v1.45.0——新增奇点科技生产成本核算，可逐层展开至采集和梳毛原料。v1.44.3——修复云同步开关与预约恢复、研究账号切换、定时钓鱼队列恢复及构建校验。v1.44.2——修复研究队列云同步「已完成研究复活」竞态——云端旧队列覆盖本地时，按游戏实时等级过滤掉目标已达成的条目（与 plan()/settleSubmitted 同口径，含正在研究任务 +1），比对时同口径过滤避免每次刷新误报覆盖。v1.44.1——toolbar「手动云同步」按钮改为与签到按钮同款青色发光样式（文字由「同步」改「手动云同步」）。v1.44.0——云同步新增市场「我的收藏」同步（localStorage.favorite 的 itemId 数组，归一化去重排序后入 payload；挂钩 Utils.setData 自动上传；云端覆盖前弹窗对比两端收藏数量由用户决定整份覆盖）+ toolbar 签到按钮旁新增「同步」按钮（仅上传本地到云端，不拉取）。v1.43.7——修复刷新时误报「云端已覆盖本地」——开关按脚本真实语义归一化比对（null 或 1 都=开、0=关），null 与 1 不再判为不同；研究按钮缺料红框内发光改呼吸动画。v1.43.6——研究队列按钮缺料提示——队首材料确实不足（复用研究队列已有的 researchStatus 判定）时，快捷按钮红边框 + 红色内发光、字保持黑色，title 补注「队首材料不足，等待补充」。v1.43.5——pull 绑定到游戏主界面顶栏 toolbar-container——进入游戏（含刷新、回退登录页后重新进入）时各发一次 GET，同一节点只拉一次、回退清空以允许再拉；服务端 GET/GET 与 PUT/PUT 各自 2 秒限流、两者互不干扰。v1.43.4——修复刷新不发 pull：从 document-idle 延后到主界面就绪后再拉。v1.43.3——云同步 uid 安全加固——覆盖/上传前实时校验当前游戏玩家 uid（pull 请求前后双闸、push 上传前后双闸、flush 检测账号切换丢弃旧状态），防止 A 回退登录页后 B 登录被 A 的云端配置串号覆盖。v1.43.2——云同步与脚本加载并行——4 个 init 立即执行不等网络，服务端不可达/挂起都不影响加载（单次请求 3 秒超时）；启动只 pull 不 push，拉取后与本地比对，一致不覆盖不通知，仅云端覆盖本地 / push 成功 / push 失败三类用通知栏反馈；回退登录页不 push、不 pull；未登录不同步、不等待 uid；设置页云同步开关，本地设置/研究队列/钓鱼预约变化时 2 秒节流自动上传；首次开启云端有数据则二选一，无数据静默启用；钓鱼预约新增 day 日期字段跨日不同步；队列条目去 submitted、本地租约不进 payload；明文 JSON + XOR/Base64 混淆传输。自动收菜按钮 60 秒往返进度 CSS keyframes 动画；研究队列（预留材料与自动结算）、自动接受任务/领奖、市场行情、采集/生产/烹饪详情优化、防呆设置、点金辅助、农业辅助（自动收菜+好友农场预览）、检查更新、定时钓鱼、炼金经验效率与越级计算等，详见脚本正文。');
new (require('node:vm').Script)(script, { filename: file });
if (!script.includes(block) || !/nekEnhancements\.init\(\);/.test(script) || !script.includes('function () { nekEnhancements.decorate(); }')) {
    throw new Error('Userscript integration anchors changed; build aborted.');
}
fs.writeFileSync(file, script.replace(/\n/g, newline));
console.log('Built v' + version + ' userscript.');
