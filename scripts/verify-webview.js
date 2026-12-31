(async () => {
  const checks = [];
  const find = selector => document.querySelector(selector);
  const invoke = (command, args = {}) => window.__TAURI_INTERNALS__.invoke(command, args);
  const named = name => find(`button[aria-label="${name}"]`);
  const button = () => find(".run");
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (label, value) => {
    if (!value) throw new Error(label);
    checks.push(label);
    document.title = `DESSEIN_STEP:${label}`;
  };
  async function until(predicate, label, timeout = 5000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (predicate()) return;
      await delay(40);
    }
    throw new Error(label);
  }
  function type(value) {
    const field = find("#draft");
    field.focus();
    const range = document.createRange();
    range.selectNodeContents(field);
    getSelection().removeAllRanges(); getSelection().addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    const board = new DataTransfer(); board.setData("text/plain", value);
    field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: board, bubbles: true, cancelable: true }));
  }
  function change(field, value) {
    const select = field instanceof HTMLSelectElement;
    Object.getOwnPropertyDescriptor(select ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value").set.call(field, value);
    field.dispatchEvent(new Event(select ? "change" : "input", { bubbles: true }));
  }
  async function connections() {
    named("选择连接").click();
    await until(() => named("本地 Agent") && named("自定义 API 网关"), "连接方式入口");
  }
  async function local(id) {
    named("本地 Agent").click();
    await until(() => find(`[data-agent="${id}"][data-state="ready"]`), `${id} 探测和登录`, 25000);
    const items = [...document.querySelectorAll(".agent")];
    const boxes = items.map(item => item.getBoundingClientRect());
    check("四个官方图标，方块同排靠左，未接入项不可选", items.length === 4 &&
      items.every(item => item.querySelector("img").naturalWidth > 0) &&
      boxes.every(rect => rect.y === boxes[0].y && rect.width === rect.height) && boxes[0].x === 24 &&
      boxes[1].left - boxes[0].right === 8 && items.slice(2).every(item => item.disabled));
    find(`[data-agent="${id}"]`).click();
    await until(() => find(`[data-agent="${id}"][aria-pressed="true"]`), "选中 Agent");
    find("footer .primary").click();
    await until(() => !find(".agent-row"), "激活本地连接");
  }
  async function readResult(label, unchanged = null) {
    await until(() => find(".sheet") || !!find(".alert"), `${label} 未返回`, 185000);
    if (!find(".sheet")) throw new Error(`${label}: ${find(".alert")?.textContent}`);
    const result = find(".sheet").textContent;
    check(`${label} 返回可复制的正文`, !!result.trim() && !result.startsWith("{") && (unchanged === null || result === unchanged));
    const evidence = find(".references");
    if (evidence) {
      evidence.click();
      await until(() => find(".sources li") && find(".sheet mark"), "展开引用");
      const spans = [...document.querySelectorAll(".sources blockquote")].map(node => node.textContent);
      check(`${label} 引用定位到正文`, spans.every(span => span && result.includes(span)) && find(".sheet").textContent === result &&
        find(".sources q")?.textContent.length > 10 && find(".evidence small").textContent.startsWith(label));
      find(".source").click();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await until(() => !find(".sources") && find(".sheet"), "收起引用");
    } else check(`${label} 无依据不补编`, !!find(".uncited"));
    named("复制并返回原应用").click();
    await until(() => find("#draft")?.textContent === "" && button()?.disabled, "复制成功后清稿");
    await invoke("check_delivery", { expected: result, cited: !!evidence });
  }
  async function gateway(sample) {
    await connections(); named("自定义 API 网关").click();
    await until(() => named("手动配置") && named("本机 Magpie"), "区分只读发现与手动网关");
    named("手动配置").click();
    await until(() => find(".gw-fields"), "网关表单");
    const endpoint = () => find(".gw-fields input[type=url]");
    const width = document.querySelector("main").getBoundingClientRect().width;
    const left = node => node.getBoundingClientRect().left;
    const right = node => width - node.getBoundingClientRect().right;
    check("原生网关：标题、表单、返回与保存外沿均距窗边 24 pt",
      [left(find(".brand")), right(find(".dismiss")), left(find("h1")), left(endpoint()), right(endpoint()),
        left(find("footer .back")), right(find("footer .primary"))].every(value => value === 24));
    const name = sample.fixture ? "回环验收" : "Magpie";
    change(find('input[placeholder="我的网关"]'), name); change(endpoint(), sample.endpoint); change(find(".gw-fields select"), "chat");
    change(find('input[placeholder="网关中的模型名或别名"]'), sample.model);
    if (sample.fixture) change(find("input[type=password]"), "dessein-fixture");
    await until(() => endpoint().value === sample.endpoint && !find("footer .soft"), "测试之前不可保存");
    const before = await invoke("get_connections");
    find("footer .primary").click();
    await until(() => find("footer .soft")?.textContent === "仅保存", "测试网关", 55000);
    find("footer .soft").click();
    await until(() => named("手动配置"), "保存网关", 30000);
    const saved = await invoke("get_connections");
    check("保存不切换或替换当前版本", saved.current === before.current && saved.activeGateway?.revision === before.activeGateway?.revision &&
      saved.saved.name === name && saved.saved.hasSecret === sample.fixture && !JSON.stringify(saved).includes("dessein-fixture"));
    named("手动配置").click(); await until(() => find("footer .primary")?.textContent === "使用此连接", "已保存的手动连接");
    find("footer .primary").click();
    await until(() => find("#draft") && find(".host").textContent === name, "显式使用网关");
    const draft = "把访谈记录整理成一页，附上每条结论对应的原话。";
    type(draft); await until(() => !button().disabled, "网关草稿就绪"); button().click();
    await until(() => find('[aria-label="发送确认"]') && find(".destination").textContent.includes(sample.endpoint), "网关版本首次发送确认");
    find("footer .primary").click();
    await readResult(name, sample.fixture ? draft : null);
  }
  try {
    await until(() => find("#draft") && !find(".keylink").disabled, "界面就绪");
    await until(() => find(".brand .mark")?.naturalWidth > 0, "加载应用图标");
    check("Dessein 标题与图标", document.title === "Dessein" && find(".brand").textContent === "Dessein");
    check("空白不能提交", !find("#draft").textContent && button().disabled);
    check("单行初始化", find(".textclip").offsetHeight === 25);
    const initial = await invoke("get_shortcut");
    const defaults = { "Control+Alt+KeyP": "⌃⌥P", "Control+Shift+KeyP": "⌃⇧P" };
    check("首选被占用时只显示已注册的备用键", (initial.combo === null ? !initial.registered : initial.registered && initial.combo in defaults)
      && find(".keylink kbd").textContent === (defaults[initial.combo] ?? ""));
    find(".keylink").click();
    const press = (code, key, modifiers) => window.dispatchEvent(new KeyboardEvent("keydown", { key, code, ...modifiers, bubbles: true }));
    const record = async (code, key, modifiers) => {
      await until(() => find(".record"), "快捷键设置");
      if (!find('.record[aria-pressed="true"]')) find(".record").click();
      await until(() => find('.record[aria-pressed="true"]'), "录制开始");
      press(code, key, modifiers);
      await until(() => find('.record[aria-pressed="false"]') && !find("footer .primary").disabled, "待保存组合");
      find("footer .primary").click();
    };
    await record("Digit9", "9", { altKey: true });
    await until(() => find("#draft") && find(".keylink kbd").textContent === "⌥9", "保存两键组合");
    check("两键组合已在系统注册", (await invoke("get_shortcut")).registered);
    find(".keylink").click();
    await until(() => find(".record"), "重新打开录制");
    find(".record").click(); await until(() => find('.record[aria-pressed="true"]'), "开始录制替代键");
    press("KeyP", "p", { ctrlKey: true, altKey: true, metaKey: true });
    await until(() => find(".error")?.textContent.includes("最多 3 个键"), "四键需要当场提示");
    check("四键不能保存，两键仍在使用", find("footer .primary").disabled && find(".record kbd").textContent === "⌥9" &&
      (await invoke("get_shortcut")).combo === "Alt+Digit9");
    await record("KeyC", "c", { metaKey: true });
    await until(() => find(".error")?.textContent.includes("编辑快捷键"), "拒绝编辑键");
    const modifiers = { ctrlKey: true, shiftKey: true };
    await record("KeyY", "y", modifiers);
    await until(() => find(".error")?.textContent.includes("占用"), "真机占用冲突");
    await record("KeyU", "u", modifiers);
    await until(() => find("#draft") && find(".keylink kbd")?.textContent === "⌃⇧U", "注册新键");
    check("拒绝保留键和占用键、保存替代组合", !find(".alert"));
    find(".keylink").click();
    await until(() => find(".restore"), "恢复默认入口");
    find(".restore").click();
    await until(() => initial.combo ? find(".record kbd")?.textContent === defaults[initial.combo] :
      find(".error")?.textContent.includes("没有可注册"), "只预填可用默认键");
    find('[aria-label="返回"]').click();
    await until(() => find("#draft"), "取消改键");
    check("取消恢复不覆盖已保存组合", find(".keylink kbd").textContent === "⌃⇧U");
    type("一\n二\n三\n四\n五\n六\n七");
    await until(() => find("#draft").clientHeight === 150, "六行上限");
    check("六行上限且可滚动", find("#draft").scrollHeight > find("#draft").clientHeight);
    type("x".repeat(65537));
    button().click();
    await until(() => find(".alert")?.textContent.includes("64 KB"), "超长输入提示");
    check("超长保留原文", find("#draft").textContent.length === 65537);
    type("帮我改写一条请假申请的提示词。");
    await until(() => find("#draft").clientHeight === 25, "恢复单行");
    button().click();
    await until(() => named("本地 Agent"), "尚未选连接先进入选择");
    await local("codex");
    await until(() => find('[aria-label="发送确认"]'), "首次宿主授权");
    find('[aria-label="返回原文"]').click();
    await until(() => find("#draft")?.textContent.includes("请假") && find("#draft").isContentEditable, "未授权保留草稿");
    button().click();
    await until(() => find('[aria-label="发送确认"] footer .primary'), "重新授权");
    find('[aria-label="发送确认"] footer .primary').click();
    await until(() => button()?.getAttribute("aria-label") === "停止等待", "进入等待");
    check("整窗等待且可原位停止", !find("#draft").isContentEditable && named("选择连接").disabled &&
      !!find('.window-film[data-material="tide"][data-busy="true"]') && !button().disabled && !find(".spinner"));
    button().click();
    await until(() => find("#draft")?.isContentEditable && button()?.getAttribute("aria-label") === "优化提示词", "停止后恢复");
    const draft = "那几段本周访谈帮我弄成给产品组看的一页吧。主要想知道用户哪里卡，不要凭感觉凑数，发生率别猜。";
    type(draft);
    await until(() => !button().disabled && find("#draft")?.textContent === draft, "新草稿就绪");
    find("#draft").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true }));
    await until(() => button()?.getAttribute("aria-label") === "停止等待", "快捷键提交");
    check("快捷键提交改写", true);
    await readResult("Codex");
    await connections(); await local("claude");
    type(draft); await until(() => !button().disabled, "Claude 草稿就绪"); button().click();
    await until(() => find('[aria-label="发送确认"] input'), "Claude 单独确认");
    find('[aria-label="发送确认"] input').click(); find("footer .primary").click();
    await readResult("Claude Code");
    check("仅此次允许不记住，原连接授权仍在", (await invoke("get_connections")).allowed.join() === "codex");
    await gateway(await invoke("gateway_sample", { fixture: true }));
    const instance = await invoke("gateway_sample", { fixture: false });
    if (!instance.fixture) await gateway(instance);
    document.title = `DESSEIN_CHECK:PASS ${checks.join("、")}；隔离剪贴板逐字核对。`;
  } catch (error) {
    const field = find("#draft");
    document.title = `DESSEIN_CHECK:FAIL ${error.message}；已通过：${checks.join("、")}；` +
      JSON.stringify({ draftLength: field?.textContent.length, fieldHeight: field?.clientHeight, alert: find(".alert")?.textContent });
  }
})();
