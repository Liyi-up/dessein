(async () => {
  const find = selector => document.querySelector(selector);
  const named = name => find(`button[aria-label="${name}"]`);
  const field = () => find("#draft");
  const invoke = (command, args = {}) => window.__TAURI_INTERNALS__.invoke(command, args);
  const native = (action = "read", point = null) => invoke("sample_panel", { action, point });
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const checks = [];
  let desktop = false;
  function check(label, value, detail = "") {
    if (!value) throw new Error(`${label} ${detail}`);
    checks.push(label); document.title = `DESSEIN_STEP:${label} ${detail}`;
  }
  async function until(test, label) {
    const end = performance.now() + 5000;
    do { if (await test()) return; await sleep(16); } while (performance.now() < end);
    throw new Error(label);
  }
  async function selectAll() {
    field().focus();
    const range = document.createRange();
    range.selectNodeContents(field());
    getSelection().removeAllRanges(); getSelection().addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    await sleep(25);
  }
  async function paste(type, data, replace = false) {
    field().focus();
    if (replace) await selectAll();
    const board = new DataTransfer(); board.setData(type, data);
    field().dispatchEvent(new ClipboardEvent("paste", { clipboardData: board, bubbles: true, cancelable: true }));
    await sleep(30);
  }
  function enter(extra = {}, target = field()) {
    return target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true, ...extra }));
  }
  async function press(shift = false) {
    if (!desktop) return enter({ shiftKey: shift }, document.activeElement);
    if (!(await native()).key) throw new Error("验收窗口失去焦点，未投递原生按键");
    await native(shift ? "shift-return" : "return");
  }
  function height() {
    return Math.ceil([...document.querySelectorAll("header, .natural, footer, .notices")].reduce((sum, node) => sum + node.getBoundingClientRect().height, 0));
  }
  async function settle() {
    await until(async () => Math.abs((await native()).height - height()) < 1 && Math.abs(innerHeight - height()) < 1, "窗口未收敛到内容高度")
      .catch(error => { throw new Error(`${error.message}：${[...document.querySelectorAll("header, .natural, footer, .notices")].map(part => `${part.tagName} ${part.getBoundingClientRect().height}/${part.offsetHeight}`).join("，")}`); });
    await sleep(35);
  }
  async function opacity(opening) {
    const action = opening ? native("show") : invoke("hide_pad");
    const values = [];
    await until(async () => {
      const sample = await native();
      values.push(sample.alpha);
      return opening ? sample.visible && sample.key && sample.alpha > .99 : !sample.visible;
    }, opening ? "原生窗口未显示" : "原生窗口未隐藏");
    await action;
    check(opening ? "原生入场" : "原生退场", (await native()).reduced || values.some(value => value > 0 && value < 1), `alpha ${values.map(value => value.toFixed(2)).join(" → ")}`);
  }
  async function travel(label, trigger) {
    await settle();
    const before = await native();
    await trigger();
    const frames = [];
    const end = performance.now() + (desktop ? 370 : 60);
    do {
      frames.push(await native());
      if (Math.abs(find("footer").getBoundingClientRect().bottom + find(".notices").offsetHeight - innerHeight) > 1)
        throw new Error(`${label} 底栏没有贴住下沿`);
      await sleep(10);
    } while (performance.now() < end);
    await settle();
    const after = await native();
    const low = Math.min(before.height, after.height), high = Math.max(before.height, after.height);
    const middle = [...new Set(frames.map(frame => frame.height))].filter(value => value > low + 1 && value < high - 1);
    check(label, high > low + 5 && (!desktop || after.reduced || middle.length >= 2) &&
      frames.every(frame => Math.abs(frame.top - before.top) < 1.5),
      `${before.height} → ${after.height} pt，中间 ${middle.length} 档`);
  }
  async function chooseMagpie(activate, saved) {
    named("本机 Magpie").click();
    await until(() => find(".model-choice"), "Magpie 未读取回环目录");
    check(saved ? "再次进入沿用已保存的模型" : "多个模型不默认选第一项，也不要求填地址",
      saved ? find(".model-choice input:checked")?.value === "fixture-group" :
        find("footer .primary").disabled && !find("input[type=url],input[type=password],.model-choice input:checked"));
    find('.model-choice input[value="fixture-group"]').click();
    find(activate ? "footer .primary" : "footer .soft").click();
    await until(() => activate ? field() : named("本机 Magpie"), "未完成 Magpie 保存");
    return invoke("get_connections");
  }
  async function referenceFlow() {
    named("引用最近对话").click();
    await until(() => document.querySelectorAll(".recent-item").length === 3, "最近三条");
    const longTitle = "验收：访谈周报要能回到原话，在保留每条结论出处的同时，核对受访者的原句、录音时间点与下一轮追问";
    const titles = () => [...document.querySelectorAll(".recent-title-label")].map(node => node.textContent);
    check("最近三条按更新排序并显示各宿主的原生标题", titles().join("/") === `验收：浮窗上沿/${longTitle}/验收：草稿 2`);
    const [short, long] = document.querySelectorAll(".recent-title");
    const track = long.querySelector(".recent-title-track"), nativeLabel = long.querySelector(".recent-title-label");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    await until(() => reduced ? long.title === longTitle : track.hasAttribute("data-loop"), "长标题未识别溢出");
    check("只有被截断的原生标题提供全文反馈", nativeLabel.scrollWidth > long.clientWidth &&
      getComputedStyle(nativeLabel).textOverflow === "ellipsis" && !short.title && !short.querySelector("[data-loop]") &&
      (reduced ? !long.querySelector("[aria-hidden]") : !long.title && long.querySelector('[aria-hidden="true"]')?.textContent === longTitle));
    find(".recent-more").click(); await until(() => titles().length === 6, "第二页");
    find(".recent-more").click(); await until(() => titles().length === 7 && !find(".recent-more"), "最后一页");
    check("三条一页，末页不显示加载更多", new Set(titles()).size === 7);
    const listWidth = innerWidth;
    document.querySelectorAll(".recent-item")[1].click();
    await until(() => find("pre.excerpt-text"), "短摘录未就绪");
    const shortReader = find("pre.excerpt-text");
    const origin = find(".excerpt-origin span");
    check("摘录中的长标题可以换行读全，正文单独展示", origin.textContent === longTitle && origin.scrollWidth === origin.clientWidth &&
      getComputedStyle(origin).whiteSpace !== "nowrap" && shortReader.textContent.includes("这段是第 1 条对话的正文") && !shortReader.textContent.includes(longTitle));
    check("短摘录按正文收起", shortReader.clientHeight < 80 && shortReader.scrollHeight === shortReader.clientHeight);
    named("查看最近对话").click();
    await until(() => find(".recent-item"), "未回到对话列表");
    await invoke("fixture_timing", { mode: "hold" });
    find(".recent-item").click();
    await until(() => find(".excerpt-wait"), "等待摘录");
    check("慢读取前不闪动、不允许引用", !find(".excerpt-reading") && find("footer .primary").disabled);
    await until(() => find(".excerpt-reading"), "慢读取没有局部反馈");
    check("读取本机记录不触发整窗潮汐", find(".window-film").dataset.busy === "false");
    await invoke("fixture_timing", { mode: "normal" });
    await until(() => find("pre.excerpt-text"), "摘录未就绪");
    await settle();
    const reader = find("pre.excerpt-text"), excerpt = reader.textContent;
    check("长摘录默认 320 pt、可滚动且窗宽不变", reader.clientHeight === 320 &&
      reader.scrollHeight > reader.clientHeight && innerWidth === listWidth, `正文 ${reader.clientHeight} pt，窗宽 ${innerWidth} pt`);
    check("引用按钮留在正文下方且可见", reader.getBoundingClientRect().bottom <= find("footer").getBoundingClientRect().top &&
      find("footer .primary").getBoundingClientRect().bottom <= innerHeight);
    find("footer .primary").click();
    await until(() => find(".detach"), "未生成引用标签");
    const button = find(".detach"), label = find(".context-chip button span");
    check("移除为 12 px 文字，26 × 26 命中区，无 SVG", button.textContent === "×" && !button.querySelector("svg") &&
      getComputedStyle(button).fontSize === getComputedStyle(label).fontSize && getComputedStyle(label).fontSize === "12px" &&
      button.offsetWidth === 26 && button.offsetHeight === 26);
    enter(); await until(() => find(".consent-excerpt pre"), "带引用必须单次确认");
    check("确认页区分本轮草稿、来源和目的地", find(".consent-excerpt pre").textContent === excerpt && find(".consent-draft pre").textContent.includes("周报") &&
      find(".consent-source").textContent.includes("Claude Code · 验收：浮窗上沿") && !!find(".destination") && !named("停止等待"));
    await settle();
    check("确认页默认展示本轮摘录并使用相同阅读高度", find(".consent-excerpt pre").clientHeight === 320);
    named("返回原文").click(); await until(() => find(".detach"), "返回不丢引用");
    find(".context-chip > button").click(); await until(() => find("pre.excerpt-text"), "回看快照");
    check("回看已引用对话能读到同一份本机正文", find("pre.excerpt-text").textContent === excerpt);
    find("footer .primary").click(); await until(() => find(".detach"), "返回引用");
    enter(); await until(() => find(".consent-excerpt pre"), "再次确认");
    await press(); await until(() => find(".sheet"), "确认引用后按 Return 没有得到回环结果");
    const wire = JSON.parse(find(".sheet").textContent.split("\n").slice(0, -1).join("\n"));
    check("回车确认后网关仅收到原稿和所选摘录", Object.keys(wire).sort().join() === "draft,reference" && wire.draft.includes("周报") && wire.reference === excerpt);
    named("复制并返回原应用").click();
    await until(() => field() && find(".detach") && find(".run").disabled, "复制后应保留同一引用并清稿");
    if (desktop) { await native("show"); await until(async () => (await native()).key, "未能再次唤出"); }
    const followup = "另写一条专门验收回退动效的指令。";
    await paste("text/plain", followup);
    find(".context-chip > button").click(); await until(() => find(".excerpt-text"), "回看上次引用");
    named("查看最近对话").click(); await until(() => find(".recent-item"), "重新列出对话");
    find(".recent-item").click(); await until(() => find(".excerpt-text"), "重选同一条对话");
    check("从最近列表重选同一对话不会丢失上次确认", find(".read-delta")?.textContent === "摘录同上次");
    find("footer .primary").click(); await until(() => field() && find(".detach"), "重选后返回草稿");
    await invoke("fixture_timing", { mode: "hold" });
    await press(); await until(() => find('[aria-label="发送确认"] footer .primary:disabled'), "未等待新草稿的引用");
    enter({}, document.activeElement);
    await invoke("fixture_timing", { mode: "normal" });
    await until(() => find(".consent-excerpt pre"), "新草稿未重新确认引用");
    const allow = find("footer .primary");
    check("聚焦草稿标题时回车保留展开动作", enter({}, find(".consent-draft summary")) && find("footer .primary") === allow);
    for (const extra of [{ repeat: true }, { isComposing: true }, { keyCode: 229 }, { shiftKey: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true }]) enter(extra, allow);
    await sleep(30);
    check("读取时的回车、长按、选词与组合键不放行", find("footer .primary") === allow && !allow.disabled);
    check("下一轮只比对本机摘录，不把复制当作新回复", find(".read-delta")?.textContent === "摘录同上次" &&
      find(".consent-draft pre").textContent === followup && find(".consent-excerpt pre").textContent === excerpt);
    await invoke("fixture_source", { update: "partial" });
    await invoke("fixture_timing", { mode: "hold" });
    named("重读对话").click(); await until(() => allow.disabled && named("重读对话").disabled, "刷新没有锁住发送");
    check("慢刷新保留已看的文字但不能发送", find(".consent-excerpt pre").textContent === excerpt);
    enter({}, document.body);
    await invoke("fixture_timing", { mode: "immediate" });
    await until(() => find('[role="alert"]') && allow.disabled && !find(".consent-excerpt pre"), "末尾半条记录误当完整");
    await invoke("fixture_source", { update: "finish" }); named("重读对话").click();
    await until(() => find(".consent-excerpt pre")?.textContent.includes("外部会话新回复") && !allow.disabled, "重读没有拿到原会话新回复");
    check("来源变化有标记且草稿不变", find(".read-delta").textContent === "可见记录有变化" && find(".consent-draft pre").textContent === followup);
    named("调整引用范围").click(); await until(() => find(".scope-list"), "进入范围选择");
    const boxes = () => [...document.querySelectorAll(".scope-part input")];
    const tail = boxes().find(box => box.closest("label").textContent.includes("方案二：保持上沿"));
    const expectedTail = tail.closest("label").querySelector("span").lastChild.textContent;
    check("能看到长回复末端与无法浏览的中间段", !!find(".scope-gap") && !tail.checked && allow.disabled);
    const extra = boxes().find(box => !box.checked && !box.disabled && box !== tail);
    extra.click(); await until(() => extra.checked, "勾选另一整段");
    check("字节预算计入标点与角色，超限片段不能加入", boxes().some(box => box.disabled) &&
      Number(find(".excerpt-tools small").textContent.split(" / ")[0]) <= 4096);
    for (const box of boxes().filter(box => box.checked)) { box.click(); await until(() => !box.checked, "取消已选片段"); }
    check("空选不可发送或预览", allow.disabled && named("预览所选摘录").disabled);
    tail.click(); await until(() => !named("预览所选摘录").disabled, "选择末段"); named("预览所选摘录").click();
    await until(() => find(".consent-excerpt pre") && !allow.disabled, "选中末段后未恢复预览");
    const chosen = find(".consent-excerpt pre").textContent;
    check("末段预览保留角色及省略位置，不带未选发言", chosen === `助手：…${expectedTail}` && !chosen.includes("外部会话新回复"));
    await invoke("fixture_source", { update: "append" });
    await until(() => document.activeElement === find(".consent-excerpt pre"), "预览后焦点未回到摘录");
    await press(); await until(() => find(".sheet"), "粘贴后在确认页再次按 Return 未发送");
    const next = JSON.parse(find(".sheet").textContent.split("\n").slice(0, -1).join("\n"));
    check("改范围后仅发送预览快照与新草稿，不拼上轮产物", Object.keys(next).sort().join() === "draft,reference" && next.draft === followup && next.reference === chosen);
    named("返回原文").click(); await until(() => find(".detach"), "带引用结果回退");
    enter(); await until(() => find(".scope-list"), "原记录变化后旧范围不再适用");
    check("原记录变化不会把旧勾选套到新位置", !boxes().some(box => box.checked) && find("footer .primary").disabled);
    await invoke("fixture_source", { update: "remove" }); named("重读对话").click();
    await until(() => find('[role="alert"]') && !find(".scope-list"), "已移除的源文件仍可选段");
    enter({}, document.body);
    check("源记录移除后仍保留新稿，不用旧摘录发送", find("footer .primary").disabled &&
      find(".consent-draft pre").textContent === followup && !find(".consent-excerpt pre"));
    named("移除对话引用").click(); await until(() => field() && !find(".detach"), "在确认页解除引用");
    check("移除不清稿、不发送并返回焦点", document.activeElement === field() && field().textContent === followup);
  }
  try {
    await until(() => field() && !find(".keylink").disabled, "编辑器未就绪");
    desktop = (await native()).desktop;
    if (desktop) await opacity(true);
    await settle();
    const start = await native();
    check("开始于单行可编辑文本", field().isContentEditable && field().clientHeight === 25 && find(".run").disabled, `window=${start.number}`);
    check("原生内容层与玻璃共用 25 pt 圆角", start.radius === 25);
    await travel("空稿进入连接", () => named("选择连接").click());
    await travel("连接进入网关选择", () => named("自定义 API 网关").click());
    await travel("网关进入手动配置", () => named("手动配置").click());
    await travel("手动配置回退", () => named("返回 API 网关").click());
    await travel("网关回退", () => named("返回连接方式").click());
    await travel("连接回退", () => named("返回").click());
    await travel("快捷键设置", () => find(".keylink").click());
    await travel("快捷键设置回退", () => named("返回").click());
    if (desktop) {
      named("选择连接").click(); await until(() => named("返回"), "进入连接");
      await sleep(45); named("返回").click(); await until(field, "中途返回");
      await sleep(260); await settle();
      check("连续切页落到最后一次请求的高度", (await native()).height === start.height);
    }
    await paste("text/plain", "试稿");
    await selectAll();
    const shortcut = (key, shiftKey = false) => field().dispatchEvent(new KeyboardEvent("keydown", { key, metaKey: true, shiftKey, bubbles: true, cancelable: true }));
    shortcut("b"); await until(() => field().querySelector("strong"), "加粗");
    shortcut("z"); await until(() => !field().querySelector("strong"), "撤销");
    shortcut("z", true); await until(() => field().querySelector("strong"), "重做");
    check("键盘可加粗、撤销和重做", field().textContent === "试稿");
    const long = Array.from({ length: 10 }, (_, index) => `第 ${index + 1} 行`).join("\n");
    await travel("粘贴时从一行展开", () => paste("text/plain", long, true));
    check("最多六行，长文在编辑器内滚动", field().clientHeight === 150 && field().scrollHeight > 150);
    await travel("替换短稿时收回一行", () => paste("text/plain", "试稿", true));
    await paste("text/plain", "x".repeat(65537), true);
    enter();
    await until(() => find(".alert")?.textContent.includes("64 KB"), "超长没有拦截");
    check("超长提示不丢稿", field().textContent.length === 65537);
    const rich = '<p><strong>周报</strong> <em>草稿</em> <a href="https://example.org/notes">材料</a></p><ul><li>甲</li><li>乙</li></ul><p>备注</p>';
    await paste("text/html", rich, true);
    const richOK = () => field()?.querySelector("strong")?.textContent === "周报" && field().querySelectorAll("li").length === 2;
    check("富文本粘贴保留强调和列表", richOK() && field().querySelector("em")?.textContent === "草稿");
    await press(true);
    await until(() => field()?.querySelector("br:not(.ProseMirror-trailingBreak)"), "Shift+Return 未换行");
    await paste("text/plain", "下一行\n\n最后");
    check("组合键换行不发送，粘贴保留空行", richOK() && field().innerText.includes("最后") && !find(".alert"));
    const beforeConfirmation = field().innerText;
    field().dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    enter({ isComposing: true });
    field().dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    enter();
    check("组字和 WebKit 候选确认不发不换行", field()?.innerText === beforeConfirmation);
    field().dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    enter({ keyCode: 229 }); enter({ repeat: true });
    check("229 和长按不提交", field()?.innerText === beforeConfirmation);
    await press();
    await until(() => named("自定义 API 网关"), "确认组字并松键后，下一次 Return 未提交至连接选择");
    named("返回").click(); await until(richOK, "返回后丢失富文本");
    check("返回保留富文本与插入点", field().contains(getSelection().anchorNode));
    const sample = await invoke("gateway_sample", { fixture: true });
    named("选择连接").click(); await until(() => named("自定义 API 网关"), "连接方式");
    named("自定义 API 网关").click(); await until(() => named("本机 Magpie"), "API 网关入口");
    const savedMagpie = await chooseMagpie(false, false);
    check("仅保存 Magpie 不切换当前连接", !savedMagpie.current && savedMagpie.magpie.model === "fixture-group");
    const activeMagpie = await chooseMagpie(true, true);
    check("使用 Magpie 沿用连接版本", activeMagpie.current === "api" && activeMagpie.activeGateway.revision === savedMagpie.magpie.revision);
    named("选择连接").click(); await until(() => named("自定义 API 网关"), "回到连接方式");
    named("自定义 API 网关").click(); await until(() => named("手动配置"), "手动入口");
    named("手动配置").click(); await until(() => find(".gw-fields"), "网关表单");
    for (const [field, value] of [[find("input[type=url]"), sample.endpoint],
      [find(".gw-fields select"), "chat"],
      [find('input[placeholder="网关中的模型名或别名"]'), sample.model]]) {
      const select = field instanceof HTMLSelectElement;
      Object.getOwnPropertyDescriptor(select ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value").set.call(field, value);
      field.dispatchEvent(new Event(select ? "change" : "input", { bubbles: true }));
    }
    find("footer .primary").click(); await until(() => find("footer .soft")?.textContent === "仅保存", "回环连接测试");
    find("footer .soft").click(); await until(() => named("手动配置"), "保存手动网关");
    const both = await invoke("get_connections");
    check("手动与 Magpie 分槽保存，不替换活动版本", both.saved.model === sample.model && both.magpie.model === "fixture-group" && both.activeGateway.revision === activeMagpie.magpie.revision);
    named("手动配置").click(); await until(() => find("footer .primary")?.textContent === "使用此连接", "已保存连接无需重测");
    find("footer .primary").click(); await until(richOK, "激活本机回环");
    await press(); await until(() => find('[aria-label="发送确认"] .reuse input'), "未出现允许并优化");
    find(".reuse input").click();
    await press(); await until(() => find(".sheet"), "粘贴后在首次确认页按 Return 未发送");
    named("返回原文").click(); await until(richOK, "键盘确认后返回原稿");
    await referenceFlow();
    await paste("text/html", rich, true); await press(true); await paste("text/plain", "下一行\n\n最后");
    await press(); await until(() => find('[aria-label="发送确认"]'), "首次授权");
    await invoke("fixture_timing", { mode: "hold" });
    await press(); await until(() => named("停止等待"), "无引用的首次确认也能用 Return 发送");
    const film = find(".window-film");
    check("运行时停止键立即可用", film.dataset.material === "tide" && film.dataset.busy === "true" &&
      !field().isContentEditable && !named("停止等待").disabled && named("选择连接").disabled);
    check("提交瞬间不闪等待层", !find(".tide-front") && getComputedStyle(film).visibility === "hidden");
    const still = matchMedia("(prefers-reduced-motion: reduce), (prefers-contrast: more), (forced-colors: active)").matches;
    if (desktop) {
      await until(() => find(".tide-front") && getComputedStyle(film).visibility === "visible", "长请求未呈现潮汐");
      const tide = find(".tide-front");
      check("整窗只挂载一组双波纹", film.querySelectorAll(".tide-front").length === 2 && !find(".rim-map,.flow-map,.material-dock,.spinner"));
      check("潮汐或静态替代使用所选材质", still ? getComputedStyle(tide).animationName === "none" && getComputedStyle(find(".still-status")).display !== "none" :
        getComputedStyle(tide).animationName === "tide-break" && getComputedStyle(find(".tide-echo")).animationDelay === "-3.2s");
      if (!still) {
        await until(() => getComputedStyle(tide).animationPlayState === "running", "前台潮汐未播放");
        const before = getComputedStyle(tide).transform; await sleep(70);
        check("实际 WebKit 中折光连续移动", getComputedStyle(tide).transform !== before);
      }
    } else {
      await sleep(350);
      check("未显示的原生窗口不启动光效", !(await native()).visible && film.dataset.awake === "false" && !find(".tide-front"));
    }
    named("停止等待").click(); await until(() => field()?.isContentEditable, "停止后未解锁");
    check("停止撤下运行态并保留原稿", film.dataset.busy === "false" && !find(".tide-front") && richOK());
    await invoke("fixture_timing", { mode: desktop ? "hold" : "normal" });
    enter({ metaKey: true }); await until(() => named("停止等待"), "兼容 ⌘↵");
    if (desktop) {
      await until(() => find(".tide-front"), "新请求未显示波纹");
      await native("outside"); await until(async () => !(await native()).key, "点击底板后未失焦");
      check("执行中点击窗外不隐藏、不取消", (await native()).visible && !!named("停止等待"));
      await invoke("hide_pad"); await until(async () => !(await native()).visible, "显式隐藏失败");
      check("隐藏时不继续播放波纹", still || !find(".tide-front") || getComputedStyle(find(".tide-front")).animationPlayState === "paused");
      await invoke("fixture_timing", { mode: "normal" });
    }
    await until(() => find(".sheet"), "回环结果");
    if (desktop) { await native("show"); await until(async () => (await native()).key, "重新唤出"); }
    const expected = "周报 草稿 材料（https://example.org/notes）\n- 甲\n- 乙\n备注\n下一行\n\n最后\n每条结论附原文。";
    check("网关只收到结构化纯文本", find(".sheet").textContent === expected, JSON.stringify(find(".sheet").textContent));
    await travel("展开依据", () => find(".references").click());
    await travel("收起依据", () => find(".references").click());
    await travel("结果返回原稿", () => named("返回原文").click());
    check("结果回退仍可编辑有格式的原稿", field().isContentEditable && richOK());
    if (desktop) {
      const rect = field().getBoundingClientRect();
      await native("click", [rect.left + 16, rect.top + 11]); await sleep(80);
      check("点击编辑器不误关闭", (await native()).key && richOK());
      await native("capture");
      const hiding = invoke("hide_pad"); await sleep(35); await native("show"); await hiding;
      await sleep(200); check("退场途中再唤出不被旧回调隐藏", (await native()).visible && (await native()).alpha > .99);
      await opacity(false);
      await native("show"); await until(async () => (await native()).key, "再次唤出");
    }
    await invoke("fixture_timing", { mode: "immediate" });
    let flashed = false;
    const observer = new MutationObserver(records => {
      if (records.some(record => [...record.addedNodes].some(node => node instanceof Element &&
        (node.matches(".tide-front") || node.querySelector(".tide-front"))))) flashed = true;
    });
    observer.observe(film, { childList: true, subtree: true });
    enter(); await until(() => named("复制并返回原应用"), "即时回环结果");
    observer.disconnect();
    check("即时返回整次请求均未挂载光层", !flashed && !find(".tide-front"));
    named("复制并返回原应用").click(); await until(() => field()?.isContentEditable && find(".run").disabled, "复制后没有清稿");
    check("复制后清稿", !(await native()).visible);
    await paste("text/html", "<ul><li><p><br></p></li></ul>");
    enter(); check("空列表和空行不能触发优化", !!field() && find(".run").disabled);
    document.title = `DESSEIN_CHECK:PASS ${desktop ? "桌面真机" : "隐藏 WebView，不验焦点或动效"}：${checks.join("、")}`;
  } catch (error) {
    document.title = `DESSEIN_CHECK:FAIL ${error.message}；步骤 ${checks.length}；页面 ${find("section")?.ariaLabel}；自然高 ${height()} / 视口 ${innerHeight}；${JSON.stringify(await native())}`;
  }
})();
