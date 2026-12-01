// Standalone scenario page for the combined subscription. It is intentionally
// separate from public/ so the existing generator page is not affected.

import {
  COMBINED_RULE_CATEGORIES,
  COMBINED_RULE_PRESETS,
} from './combined.js';

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function scriptJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function renderCombinedProfilePage({ token }) {
  const categories = COMBINED_RULE_CATEGORIES.map(
    (category, index) => `
      <label class="rule-item">
        <input type="checkbox" value="${escapeHtml(category.name)}" data-rule-index="${index}" />
        <span>${escapeHtml(category.name)}</span>
      </label>`,
  ).join('');

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>场景订阅 · CloudflareSub</title>
  <link rel="stylesheet" href="/styles.css" />
  <style>
    .combined-page { max-width: 980px; margin: 0 auto; padding: 32px 20px 64px; }
    .combined-page h1 { margin-bottom: 8px; }
    .combined-page .lead { color: #9aa4b2; margin-bottom: 24px; }
    .combined-card { border: 1px solid rgba(255,255,255,.12); border-radius: 16px; padding: 20px; margin-bottom: 18px; background: rgba(255,255,255,.03); }
    .preset-row { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px; }
    .preset-row button { cursor: pointer; }
    .rule-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
    .rule-item { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border: 1px solid rgba(255,255,255,.1); border-radius: 10px; }
    .rule-item input { width: 16px; height: 16px; }
    .field-row { display: grid; gap: 8px; margin: 18px 0; }
    .field-row input[type="text"] { width: 100%; box-sizing: border-box; }
    .result-box { display: flex; gap: 10px; margin-top: 14px; }
    .result-box input { flex: 1; min-width: 0; }
    .hint { color: #9aa4b2; font-size: 13px; line-height: 1.7; }
    .status { min-height: 22px; color: #f0b90b; font-size: 13px; }
  </style>
</head>
<body>
  <main class="combined-page">
    <h1>场景订阅</h1>
    <p class="lead">同一套 52 个节点（50 个 VMess 优选 IP + 1 个 VLESS REALITY + 1 个 Hysteria2 UDP），按用途选择规则。</p>

    <section class="combined-card">
      <h2>规则预设</h2>
      <div class="preset-row">
        <button type="button" data-preset="streaming">看视频</button>
        <button type="button" data-preset="download">下载</button>
        <button type="button" data-preset="all">全部规则</button>
        <button type="button" data-preset="minimal">最小规则</button>
      </div>
      <div class="rule-grid" id="rule-grid">${categories}</div>
      <p class="hint">规则只影响流量分流，节点本身不会变化。</p>
    </section>

    <section class="combined-card">
      <div class="field-row">
        <label for="profile-name">配置名称（写入订阅文件名）</label>
        <input id="profile-name" type="text" maxlength="60" value="combined" />
      </div>
      <button type="button" id="generate">生成订阅链接</button>
      <div class="status" id="status"></div>
      <div class="result-box">
        <input id="result-url" type="text" readonly placeholder="生成后显示订阅链接" />
        <button type="button" id="copy">复制</button>
      </div>
      <p class="hint">把链接导入 Clash Verge Rev / Mihomo 即可。链接包含访问令牌，请勿公开分享。</p>
    </section>
  </main>

  <script>
    const TOKEN = ${scriptJson(token)};
    const PRESETS = ${scriptJson(COMBINED_RULE_PRESETS)};
    const grid = document.getElementById('rule-grid');
    const nameInput = document.getElementById('profile-name');
    const resultInput = document.getElementById('result-url');
    const status = document.getElementById('status');

    function setSelected(names) {
      const wanted = new Set(names);
      grid.querySelectorAll('input[type="checkbox"]').forEach((input) => {
        input.checked = wanted.has(input.value);
      });
    }

    function selectedNames() {
      return Array.from(grid.querySelectorAll('input[type="checkbox"]:checked')).map((input) => input.value);
    }

    document.querySelectorAll('[data-preset]').forEach((button) => {
      button.addEventListener('click', () => {
        const preset = PRESETS[button.dataset.preset] || PRESETS.minimal;
        setSelected(preset);
        status.textContent = '已应用预设：' + button.textContent;
      });
    });

    document.getElementById('generate').addEventListener('click', () => {
      const rules = selectedNames();
      if (!rules.length) {
        status.textContent = '请至少选择一条规则。';
        return;
      }
      const name = (nameInput.value || 'combined').trim().slice(0, 60);
      const query = new URLSearchParams();
      query.set('selectedRules', JSON.stringify(rules));
      query.set('name', name);
      resultInput.value = location.origin + '/combined/' + encodeURIComponent(TOKEN) + '?' + query.toString();
      status.textContent = '已生成。';
    });

    document.getElementById('copy').addEventListener('click', async () => {
      if (!resultInput.value) return;
      try {
        await navigator.clipboard.writeText(resultInput.value);
        status.textContent = '已复制。';
      } catch {
        resultInput.select();
        status.textContent = '请手动复制。';
      }
    });

    setSelected(PRESETS.streaming);
  </script>
</body>
</html>`;
}
