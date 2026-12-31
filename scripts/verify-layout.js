(async () => {
  const find = selector => document.querySelector(selector);
  async function wait(selector) {
    const deadline = Date.now() + 6000;
    while (!find(selector)) {
      if (Date.now() > deadline) throw new Error(selector);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    return find(selector);
  }
  try {
    (await wait('button[aria-label="选择连接"]')).click();
    (await wait('button[aria-label="自定义 API 网关"]')).click();
    (await wait('button[aria-label="手动配置"]')).click();
    await wait(".gw-fields");
    const shell = find("main").getBoundingClientRect();
    const left = selector => find(selector).getBoundingClientRect().left - shell.left;
    const right = selector => shell.right - find(selector).getBoundingClientRect().right;
    const expected = innerWidth <= 480 ? 16 : 24;
    const insets = { brand: left(".brand"), close: right(".dismiss"), heading: left("h1"),
      fieldLeft: left("input[type=url]"), fieldRight: right("input[type=url]"),
      back: left("footer .back"), save: right("footer .primary") };
    const evidence = `${shell.width} pt · ${JSON.stringify(insets)}`;
    if (shell.width !== innerWidth || Object.values(insets).some(value => Math.abs(value - expected) > 0.01))
      throw new Error(evidence);
    document.title = `DESSEIN_CHECK:PASS ${evidence}`;
  } catch (error) { document.title = `DESSEIN_CHECK:FAIL ${error.message}`; }
})();
