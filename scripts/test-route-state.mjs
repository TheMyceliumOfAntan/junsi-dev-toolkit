/**
 * RDD 路由锁 + 阶段门禁回归测试
 *
 * 在临时目录里搭一个最小插件宿主（stub @opencode/plugin + mock ctx），
 * 真实加载 .opencode/plugins/junsi-dev-toolkit.js，断言：
 *   1. 新需求首条消息 → RDD / clarify
 *   2. 用户说「开始」→ implement
 *   3. 干活中补充新需求 → 打回 clarify
 *   4. 补充同类问题（报错关键词）→ 不抢锁
 *   5. 新会话独立匹配
 *   6. 显式「切换路由」→ 解锁重新匹配
 *   7. rdd-phase 状态迁移
 *   8. 旧格式 route-state.json 不生效
 *   9. 破坏性操作/文件写入护栏
 *  10. V2 钩子路径（只走 context）
 *  11. Bug 修复门禁：方案未确认不放行、确认只对当轮生效
 *  12. 硬门禁：未确认禁止写文件 + PR 评审先分类（execute.before 拦截）
 *
 * 用法: node scripts/test-route-state.mjs [repoDir]
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { pathToFileURL } from 'url';

const repoDir = path.resolve(process.argv[2] || process.cwd());
const pluginSrc = path.join(repoDir, '.opencode/plugins/junsi-dev-toolkit.js');
const skillsSrc = path.join(repoDir, '.agents/skills/junsi-dev-toolkit');

if (!fs.existsSync(pluginSrc)) {
  console.error(`找不到插件: ${pluginSrc}`);
  process.exit(1);
}

let failed = 0;
const pass = (msg) => console.log(`  [PASS] ${msg}`);
const fail = (msg) => {
  console.log(`  [FAIL] ${msg}`);
  failed += 1;
};
const check = (cond, msg) => (cond ? pass(msg) : fail(msg));

/* ---------- 临时宿主 ---------- */
const harness = fs.mkdtempSync(path.join(os.tmpdir(), 'junsi-rdd-'));
fs.writeFileSync(path.join(harness, 'package.json'), JSON.stringify({ name: 'junsi-rdd-harness', type: 'module' }));
const pluginDir = path.join(harness, '.opencode/plugins');
fs.mkdirSync(pluginDir, { recursive: true });
fs.copyFileSync(pluginSrc, path.join(pluginDir, 'junsi-dev-toolkit.js'));
fs.cpSync(skillsSrc, path.join(harness, '.agents/skills/junsi-dev-toolkit'), { recursive: true });

const stubDir = path.join(harness, 'node_modules/@opencode/plugin');
fs.mkdirSync(stubDir, { recursive: true });
fs.writeFileSync(path.join(stubDir, 'package.json'), JSON.stringify({ name: '@opencode/plugin', type: 'module', main: 'index.js' }));
fs.writeFileSync(path.join(stubDir, 'index.js'), 'export const Plugin = { define: (def) => def };\n');

const projectDir = path.join(harness, 'project');
fs.mkdirSync(projectDir, { recursive: true });

/* 分支纪律依赖真实 git 仓库 */
const git = (...args) => execFileSync('git', args, { cwd: projectDir, stdio: 'ignore' });
git('init', '-q');
git('-c', 'user.email=test@test', '-c', 'user.name=test', '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'init', '-q');
const branchName = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: projectDir, encoding: 'utf8' }).trim();

const mod = await import(pathToFileURL(path.join(pluginDir, 'junsi-dev-toolkit.js')).href);
const def = mod.default;

/* ---------- mock ctx ---------- */
const tools = new Map();
const hooks = new Map();
const makeTransform = (sink) => async (cb) => {
  const editor = {
    add: (item) => sink.push(item),
    get: () => undefined,
    update: () => {},
    remove: () => {},
    list: () => [],
  };
  await cb(editor);
  return { dispose: async () => {} };
};

const ctx = {
  location: { directory: projectDir, project: { id: 'test', directory: projectDir, canonical: projectDir } },
  app: {},
  options: {},
  agent: {
    list: async () => ({ data: [] }),
    transform: async (cb) => {
      const editor = { list: () => [], get: () => undefined, update: () => {}, remove: () => {}, default: () => {} };
      await cb(editor);
      return { dispose: async () => {} };
    },
  },
  tool: {
    hook: async (name, cb) => {
      hooks.set(name, cb);
      return { dispose: async () => {} };
    },
    transform: async (cb) => {
      const editor = {
        add: (item) => tools.set(item.name, item),
        get: () => undefined,
        update: () => {},
        remove: () => {},
        list: () => [...tools.keys()],
      };
      await cb(editor);
      return { dispose: async () => {} };
    },
  },
  skill: { transform: makeTransform([]) },
  session: {
    hook: async (name, cb) => {
      hooks.set(name, cb);
      return { dispose: async () => {} };
    },
    get: async () => ({ agent: '' }),
    prompt: async () => {},
  },
  event: { subscribe: () => (async function* () {})() },
};

await def.setup(ctx);

const promptHook = hooks.get('prompt');
const contextHook = hooks.get('context');
if (!promptHook || !contextHook) {
  console.error('prompt/context 钩子未注册');
  process.exit(1);
}

const stateFile = path.join(projectDir, '.memory/route-state.json');
const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return null;
  }
};
const sessionState = (sid) => {
  const data = readState();
  return data && data.sessions ? data.sessions[sid] || null : null;
};
const resetAll = () => fs.writeFileSync(stateFile, JSON.stringify({ version: 2, sessions: {} }));

const send = async (sid, text) => {
  const ev = { sessionID: sid, prompt: { text }, delivery: 'queue' };
  await promptHook(ev);
  const ctxEv = { sessionID: sid, system: [] };
  await contextHook(ctxEv);
  const injected = ctxEv.system.map((s) => s.text || '').join('\n');
  return { ev, injected };
};

const hasPhase = (injected, phase) => injected.includes(`阶段门禁：${phase.toUpperCase()}`);

/* V2 真实路径：不调 prompt 钩子，只给 context 传 messages */
const sendV2 = async (sid, text, id) => {
  const ctxEv = {
    sessionID: sid,
    system: [],
    messages: [{ id: id || `msg_${sid}_${text.length}`, role: 'user', content: [{ type: 'text', text }] }],
  };
  await contextHook(ctxEv);
  return ctxEv.system.map((s) => s.text || '').join('\n');
};

console.log('\n== 1. 新需求首条 → RDD / clarify ==');
{
  const { injected, ev } = await send('s1', '帮我加个登录页，要支持记住密码');
  check(ev.prompt.text === '帮我加个登录页，要支持记住密码', 'prompt 未被改写');
  check(injected.includes('路由：`requirements-driven-dev`'), '命中 RDD 路由');
  check(injected.includes('验证按变更类型'), '路由注入含验证层级要求');
  check(injected.includes('playwright'), '路由注入点明 UI 用 playwright 验');
  check(hasPhase(injected, 'clarify'), '注入 CLARIFY 门禁横幅');
  check(injected.includes('禁止'), '横幅含禁止改代码');
  check(sessionState('s1')?.phase === 'clarify', '状态文件 phase=clarify');

  const second = await send('s1', '补充：还要支持邮箱验证');
  check(!second.injected.includes('## Phase 1: CLARIFY'), '子技能全文只在首轮注入，后续不重复');
}

console.log('\n== 2. 用户说「开始」→ implement ==');
{
  const { injected } = await send('s1', '开始');
  check(hasPhase(injected, 'implement'), '注入 IMPLEMENT 门禁横幅');
  check(injected.includes('git -c commit.gpgsign=false commit'), '横幅提示 checkpoint 命令');
  check(sessionState('s1')?.phase === 'implement', '状态文件 phase=implement');
  check(sessionState('s1')?.baseBranch === branchName, `记录基线分支 ${branchName}`);
  check(injected.includes('禁止为备份新建/切换分支'), '横幅提示 checkpoint 不建分支');
}

console.log('\n== 3. 干活中补充同类问题（报错）→ 不抢锁 ==');
{
  const { injected } = await send('s1', '这个按钮点了报错，显示异常');
  check(sessionState('s1')?.route === 'requirements-driven-dev', '路由仍锁定 RDD');
  check(injected.includes('路由：`requirements-driven-dev`'), '仍注入 RDD 流程');
  check(!injected.includes('路由：`diagnose-before-fix`'), '未被 diagnose 抢走');
  check(injected.includes('已锁定'), '提示疑似意图但沿用当前流程');
}

console.log('\n== 4. 补充新需求 → 打回 clarify ==');
{
  const { injected } = await send('s1', '再加个注册页，顺便支持邮箱验证');
  check(hasPhase(injected, 'clarify'), '阶段回到 CLARIFY');
  check(injected.includes('范围变更'), '提示范围变更需重新确认');
  check(sessionState('s1')?.phase === 'clarify', '状态文件 phase=clarify');
}

console.log('\n== 5. 疑问句不算确认 ==');
{
  const { injected } = await send('s1', '可以吗？');
  check(hasPhase(injected, 'clarify'), '「可以吗？」不触发放行');
  check(sessionState('s1')?.phase === 'clarify', 'phase 仍为 clarify');
}

console.log('\n== 6. 新会话独立匹配 ==');
{
  const { injected } = await send('s2', '这个接口报错 500 了');
  check(injected.includes('路由：`diagnose-before-fix`'), '新会话命中 diagnose');
  check(sessionState('s2')?.route === 'diagnose-before-fix', '新会话独立记录路由');
  check(sessionState('s1')?.route === 'requirements-driven-dev', '旧会话状态不受影响');
}

console.log('\n== 7. 显式「切换路由」→ 解锁 ==');
{
  await send('s1', '切换路由');
  check(sessionState('s1') === null, '本会话锁已清除');
  const { injected } = await send('s1', '帮我修一下这个报错');
  check(injected.includes('路由：`diagnose-before-fix`'), '重新匹配到 diagnose');
}

console.log('\n== 8. rdd-phase 状态迁移 ==');
{
  await send('s3', '加个搜索功能');
  const tool = tools.get('rdd-phase');
  check(Boolean(tool), 'rdd-phase 工具已注册');
  const run = async (action) => {
    const out = await tool.execute({ action }, { sessionID: 's3', directory: projectDir });
    return typeof out === 'string' ? out : out?.content || '';
  };
  check(sessionState('s3')?.phase === 'clarify', '初始 clarify');
  const planOut = await run('plan');
  check(sessionState('s3')?.phase === 'plan-pending', 'plan → plan-pending');
  check(planOut.includes('等用户'), 'plan 返回等待确认提示');
  const startOut = await run('start');
  check(sessionState('s3')?.phase === 'implement', 'start → implement');
  check(sessionState('s3')?.baseBranch === branchName, 'start 记录基线分支');
  check(startOut.includes('不要为备份新建分支'), 'start 返回分支纪律');
  const doneOut = await run('done');
  check(sessionState('s3')?.phase === 'verify', 'done → verify');
  check(doneOut.includes('收尾必须回基线分支'), 'done 返回收尾分支指令');
  const status = await run('status');
  check(status.includes('verify'), 'status 返回当前阶段');
  const { injected } = await send('s3', '继续');
  check(injected.includes('收尾分支纪律'), 'VERIFY 横幅含收尾分支纪律');
  check(injected.includes(`当前分支：\`${branchName}\``), 'VERIFY 横幅显示当前分支');
  check(injected.includes('playwright'), 'VERIFY 横幅要求 UI 用 playwright 实际页面验证');
  check(injected.includes('原始场景没复测'), 'VERIFY 横幅要求原始场景复测');
  check(injected.includes('filtered out'), 'VERIFY 横幅说明被过滤的测试不算跑过');
  check(injected.includes('flaky'), 'VERIFY 横幅要求报告 flaky');
}

console.log('\n== 9. 旧格式 route-state.json 不生效 ==');
{
  fs.writeFileSync(
    stateFile,
    JSON.stringify({ activeRoute: 'project-docs', activatedAt: new Date().toISOString(), locked: true }),
    'utf8'
  );
  const { injected } = await send('s4', '新增一个导出接口');
  check(injected.includes('路由：`requirements-driven-dev`'), '旧锁不影响新匹配');
  const data = readState();
  check(data && data.version === 2, '状态文件已升级为 v2');
}

console.log('\n== 10. 破坏性操作护栏 ==');
{
  const { injected } = await send('s5', '今天天气怎么样');
  check(injected.includes('破坏性操作硬规则'), '纯问答也注入安全硬规则');
  check(injected.includes('大小写不敏感'), '安全规则写明 PowerShell 变量名不区分大小写');
  check(injected.includes('文件编辑必须用编辑工具'), '安全规则写明禁止 PowerShell 写文件');
  const again = await send('s5', '再问一句');
  check(again.injected.includes('破坏性操作硬规则'), '第二轮仍注入安全硬规则');

  const guard = hooks.get('execute.before');
  check(Boolean(guard), 'tool.execute.before → execute.before 已注册');
  const blocked = async (cmd) => {
    try {
      await guard({
        tool: 'bash',
        sessionID: 's5',
        agent: 'build',
        messageID: 'm1',
        id: 'c1',
        input: { command: cmd },
      });
      return false;
    } catch {
      return true;
    }
  };
  check(await blocked('Remove-Item $HOME -Recurse -Force'), '拦截 Remove-Item $HOME -Recurse');
  check(await blocked('rm -rf ~'), '拦截 rm -rf ~');
  check(await blocked('rm -rf %USERPROFILE%\\*'), '拦截 %USERPROFILE% 通配符');
  check(await blocked('Remove-Item C:\\Users\\tmoam -Recurse'), '拦截用户目录根');
  check(await blocked('Remove-Item ~/.ssh -Recurse -Force'), '拦截 .ssh');
  check(await blocked('Remove-Item ~/.cargo -Recurse'), '拦截 .cargo');
  check(await blocked('Remove-Item -Recurse -Force C:\\Users'), '拦截裸写的 C:\\Users');
  check(await blocked('Remove-Item C:\\Users -Recurse -Force'), '拦截 C:\\Users（-Recurse 在后）');
  check(await blocked('Remove-Item -Recurse -Force "C:\\Users"'), '拦截带引号的 C:\\Users');
  check(
    await blocked('$h = Join-Path $env:TEMP "qml-shot\\home"\nRemove-Item -Recurse -Force (Split-Path $h)'),
    '拦截 Split-Path 算出的删除目标'
  );
  check(await blocked('Remove-Item -Recurse -Force "$env:TEMP\\..\\..\\"'), '拦截 .. 上跳的删除目标');
  check(!(await blocked('Remove-Item -Recurse -Force -Confirm:$false .\\dist')), '放行 -Confirm:$false 的项目内删除');
  check(!(await blocked('Remove-Item -Recurse -WhatIf $target')), '放行 -WhatIf 演练');
  check(!(await blocked('Remove-Item -Recurse -Force .\\dist -ErrorAction $pref')), '放行目标之外的变量');
  check(!(await blocked('Remove-Item -Recurse -Force .\\dist   # 不要碰 $HOME')), '放行行尾注释里的变量');
  check(
    !(await blocked(
      '$d = Get-ChildItem C:\\ -Directory\nforeach ($x in $d) { if ($x.FullName -eq (Split-Path $env:USERPROFILE)) { "危险" } }'
    )),
    '放行只检测不删除的脚本'
  );
  check(await blocked('Remove-Item -Recurse -Force $HoMe'), '拦截 $HoMe（变量名大小写不敏感）');
  check(!(await blocked('Remove-Item -Recurse -Force "$env:TEMP\\qml-shot"')), '放行 $env:TEMP 下的清理');
  check(await blocked('$temp = "D:\\evil"; Remove-Item -Recurse -Force "$temp\\x"'), '拦截 $temp 拼出的目标（不是 $env:TEMP）');
  check(await blocked('Remove-Item -Recurse -Force "$env:USERPROFILE\\x"'), '拦截 $env:USERPROFILE 下的删除');
  check(!(await blocked('Remove-Item .\\node_modules -Recurse -Force')), '放行项目内 node_modules');
  check(!(await blocked('rm -rf ./dist')), '放行项目内 dist');
  check(!(await blocked('ls ~/.cargo')), '普通读取不拦截');
  check(await blocked('Set-Content -Path D:\\x\\a.js -Value "x"'), '拦截 Set-Content 写 .js');
  check(await blocked('"x" | Out-File -Encoding utf8 README.md'), '拦截 Out-File 写 .md');
  check(!(await blocked('Set-Content -Path $env:TEMP\\a.txt -Value "x"')), '放行写 .txt 临时文件');
  check(
    !(await blocked('[IO.File]::WriteAllText($p, $s, [Text.UTF8Encoding]::new($false))')),
    '放行 WriteAllText 显式 UTF-8'
  );
  check(!(await blocked('Get-Content README.md -TotalCount 5')), '放行读取 .md');
  check(
    !(await blocked('cd "C:/Users/tmoam/.local/share/opencode/worktree/3b854a/x"; Remove-Item -LiteralPath "qomicex-downloader-rust" -Force')),
    '放行 -Force（非递归）+ worktree 路径'
  );
  check(
    !(await blocked('Remove-Item -Recurse -Force "C:\\Users\\tmoam\\.local\\share\\opencode\\worktree\\3b854a\\x"')),
    '放行自管 worktree 目录下的递归删除'
  );
  check(
    !(await blocked('Remove-Item -Recurse -Force "C:\\Users\\tmoam\\AppData\\Local\\Temp\\qml-shot"')),
    '放行 TEMP 目录下的递归删除'
  );
  check(await blocked('Remove-Item -Recurse -Force "C:\\Users\\tmoam\\AppData\\Roaming\\x"'), '仍拦截 AppData 其它目录');
  check(await blocked('Remove-Item -Recurse -Force C:\\Users'), '仍拦截裸 C:\\Users');
}

console.log('\n== 11. V2 钩子路径（只走 context） ==');
{
  const first = await sendV2('s7', '帮我加个注册页', 'msg_7_1');
  check(first.includes('路由：`requirements-driven-dev`'), '仅 context 钩子也能注入路由');
  check(first.includes('破坏性操作硬规则'), '仅 context 钩子也注入安全规则');
  check(hasPhase(first, 'clarify'), '仅 context 钩子也注入阶段门禁');

  const dup = await sendV2('s7', '帮我加个注册页', 'msg_7_1');
  check(dup.includes('破坏性操作硬规则'), '同一 messageID 仍注入安全规则');
  check(!dup.includes('路由：`requirements-driven-dev`'), '同一 messageID 不重复计算路由');
}

console.log('\n== 12. Bug 修复门禁（方案未确认不放行） ==');
{
  const first = await send('s8', '这个接口报错 500 了');
  check(first.injected.includes('路由：`diagnose-before-fix`'), '命中 diagnose 路由');
  check(first.injected.includes('修复门禁：方案未确认'), '注入 🚫 方案未确认横幅');
  check(first.injected.includes('改完后用户可见行为'), '横幅要求写用户可见行为');
  check(first.injected.includes('降级与副作用'), '横幅要求写降级与副作用');
  check(first.injected.includes('冒充修复'), '横幅禁止用降级冒充修复');

  const doubt = await send('s8', '这个能修吗？');
  check(doubt.injected.includes('修复门禁：方案未确认'), '疑问句不放行');

  const approve = await send('s8', '按这个改');
  check(approve.injected.includes('修复门禁已批准'), '「按这个改」→ 放行');
  check(!approve.injected.includes('修复门禁：方案未确认'), '放行轮不注入禁止横幅');
  check(!approve.injected.includes('## 修复门禁（硬性'), '已批准后不重复灌整篇门禁规则');

  const next = await send('s8', '顺便看看日志');
  check(!next.injected.includes('修复门禁：方案未确认'), '批准按任务保持，下一轮不再重复拦');

  const negate = await send('s8', '先别改，给我看方案');
  check(negate.injected.includes('修复门禁：方案未确认'), '「先别改」不放行');
}

console.log('\n== 13. 硬门禁：未确认禁止写文件 + PR 评审先分类 ==');
{
  resetAll();
  const guard = hooks.get('execute.before');
  const tryTool = async (sid, tool, input) => {
    try {
      await guard({ sessionID: sid, tool, input: input || { filePath: 'x.ts', content: '' } });
      return false;
    } catch {
      return true;
    }
  };

  const bug = await send('s9', '这个页面点击按钮崩溃了');
  check(bug.injected.includes('修复门禁：方案未确认'), '未确认注入修复门禁横幅');
  check(await tryTool('s9', 'edit'), '未确认时拦截 edit');
  check(await tryTool('s9', 'write'), '未确认时拦截 write');
  check(await tryTool('s9', 'apply_patch'), '未确认时拦截 apply_patch');
  check(!(await tryTool('s9', 'bash')), '不拦截 bash（只读取证可用）');
  check(
    !(await tryTool('s9', 'write', { filePath: `${os.tmpdir()}\\helper.js`, content: 'x' })),
    '项目外临时脚本不被门禁拦'
  );

  await send('s9', '按这个改\n\nHow it got there\nworked for 5m, no changes');
  check(!(await tryTool('s9', 'edit')), '第三方调用方追加环境信息时仍识别放行');

  await send('s9', '今天几号');
  check(!(await tryTool('s9', 'edit')), '非 Bug 消息不再卡死门禁');

  resetAll();
  const pr = await send('s10', '处理 PR 审查意见');
  check(pr.injected.includes('PR 评审门禁'), '注入 PR 评审门禁横幅');
  check(pr.injected.includes('威胁模型'), 'PR 门禁要求安全意见过威胁模型');
  check(pr.injected.includes('HTML'), 'PR 门禁禁止 HTML→纯文本降级');
  check(await tryTool('s10', 'edit'), 'PR 评审未确认时拦截 edit');

  await send('s10', '按这个改');
  check(!(await tryTool('s10', 'edit')), 'PR 评审确认后放行 edit');

  resetAll();
  await send('s11', '加个搜索功能');
  await send('s11', '开始');
  check(!(await tryTool('s11', 'edit')), 'RDD implement 阶段不误拦');
  const uiBug = await send('s11', '这个按钮点了没反应，布局也错位了');
  check(uiBug.injected.includes('修复门禁：方案未确认'), 'RDD 锁定时报 UI 问题也注入修复门禁');
  check(await tryTool('s11', 'edit'), 'RDD 锁定时报 UI 问题同样拦截写文件');
  await send('s11', '继续改吧');
  check(!(await tryTool('s11', 'edit')), '「继续改吧」放行');

  resetAll();
  await send('s12', '页面白屏了');
  check(await tryTool('s12', 'write'), 's12 未确认时拦截 write');
  await send('s12', '开始 环境：HyperFrames appends this');
  check(!(await tryTool('s12', 'edit')), '同行追加环境信息也识别放行');

  resetAll();
  const quoted = await send(
    's13',
    '页面还是白屏，我之前说过：按这个改，日志如下。' + '详细堆栈和复现步骤'.repeat(5)
  );
  check(await tryTool('s13', 'write'), '长消息里引用口令不误判为放行');
}

console.log('\n== 14. 批准按任务持久化 + 推送后重新确认 ==');
{
  resetAll();
  const guard = hooks.get('execute.before');
  const tryTool = async (sid, tool) => {
    try {
      await guard({ sessionID: sid, tool, input: { filePath: 'x.ts', content: '' } });
      return false;
    } catch {
      return true;
    }
  };
  const after = hooks.get('execute.after');
  check(Boolean(after), 'execute.after 已注册');

  await send('s14', '页面白屏了');
  check(await tryTool('s14', 'edit'), '新任务先拦截');

  await send('s14', '按这个改');
  check(!(await tryTool('s14', 'edit')), '批准后放行');

  await send('s14', '日志在这');
  check(!(await tryTool('s14', 'edit')), '同一任务后续消息保持放行（不再反复批准）');

  await after({
    sessionID: 's14',
    tool: 'bash',
    input: { command: 'git push origin master' },
    status: 'completed',
    result: {},
  });
  check(await tryTool('s14', 'edit'), 'push 后重新要求确认');

  await send('s14', '按这个改');
  check(!(await tryTool('s14', 'edit')), '重新确认后放行');

  await send('s14', '还有一个 issue：按钮错位');
  check(await tryTool('s14', 'edit'), '新 Bug 报告重新要求确认');
}

console.log('\n== 15. 无路由命中的 Bug 报告：批准可持久化 + 无人值守 ==');
{
  resetAll();
  const guard = hooks.get('execute.before');
  const tryTool = async (sid, tool) => {
    try {
      await guard({ sessionID: sid, tool, input: { filePath: 'x.ts', content: '' } });
      return false;
    } catch {
      return true;
    }
  };

  await send('s16', '按钮错位了');
  check(await tryTool('s16', 'edit'), '无路由 Bug 报告先拦截');

  await send('s16', '按这个改');
  check(!(await tryTool('s16', 'edit')), '无路由会话批准可持久化');

  await send('s16', '日志里还是报错：error at line 42');
  check(!(await tryTool('s16', 'edit')), '后续报错日志不重置批准（可无人值守）');

  await send('s16', '下一个 issue：另一个页面布局错位');
  check(await tryTool('s16', 'edit'), '明确新任务才重新要求确认');
}

console.log('\n== 16. 无人值守模式（项目级，覆盖子代理会话） ==');
{
  resetAll();
  const guard = hooks.get('execute.before');
  const tryTool = async (sid, tool) => {
    try {
      await guard({ sessionID: sid, tool, input: { filePath: 'x.ts', content: '' } });
      return false;
    } catch {
      return true;
    }
  };
  const after = hooks.get('execute.after');

  const on = await send('s17', '开启无人值守');
  check(on.injected.includes('无人值守模式已开启'), '开启后注入无人值守横幅');

  await send('s17', '页面崩溃了');
  check(!(await tryTool('s17', 'edit')), '无人值守下 Bug 报告不拦截');

  await send('s18', '这个按钮错位了');
  check(!(await tryTool('s18', 'edit')), '子代理会话继承无人值守');

  await after({
    sessionID: 's17',
    tool: 'bash',
    input: { command: 'git push origin master' },
    status: 'completed',
    result: {},
  });
  check(!(await tryTool('s17', 'edit')), '无人值守下推送后不重新要求确认');

  const off = await send('s19', '关闭无人值守');
  check(!off.injected.includes('无人值守模式已开启'), '关闭后不再注入横幅');

  await send('s19', '页面崩溃了');
  check(await tryTool('s19', 'edit'), '关闭后恢复门禁');
}

console.log('\n== 17. 任务批准项目级生效（子代理会话继承） ==');
{
  resetAll();
  const guard = hooks.get('execute.before');
  const tryTool = async (sid, tool) => {
    try {
      await guard({ sessionID: sid, tool, input: { filePath: 'x.ts', content: '' } });
      return false;
    } catch {
      return true;
    }
  };
  const after = hooks.get('execute.after');

  await send('s20', '页面崩溃了');
  check(await tryTool('s20', 'edit'), '主控未批准先拦');

  await send('s20', '按这个改');
  check(!(await tryTool('s20', 'edit')), '主控批准后放行');

  await send('s21', '这个按钮错位了');
  check(!(await tryTool('s21', 'edit')), '子代理会话继承项目级批准');

  await after({
    sessionID: 's21',
    tool: 'bash',
    input: { command: 'git push origin master' },
    status: 'completed',
    result: {},
  });
  check(await tryTool('s21', 'edit'), 'push 后批准失效');

  await send('s21', '按这个改');
  check(!(await tryTool('s21', 'edit')), '重新批准后放行');

  await send('s21', '新任务：另一个问题');
  check(await tryTool('s21', 'edit'), '新任务清掉项目级批准');
}

fs.rmSync(harness, { recursive: true, force: true });

console.log(failed ? `\n== 失败 ${failed} 项 ==` : '\n== 全部通过 ==');
process.exit(failed ? 1 : 0);
