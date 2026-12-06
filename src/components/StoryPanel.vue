<script setup>
import { ref, computed, watch } from 'vue'
import { buildStoryPrompt, parseStoryText } from '../utils/story'
import { loadStory, saveStory, deleteStory } from '../utils/storage'

const props = defineProps({
  deckId: { type: String, default: '' },
  deckName: { type: String, default: '' },
  deckWords: { type: Array, default: () => [] }
})
const emit = defineEmits(['close'])

const story = ref(null)
const showPromptModal = ref(false)
const showImportModal = ref(false)
const promptText = ref('')
const importText = ref('')
const copied = ref(false)
const importError = ref('')

// 遮挡背诵模式：英文用下划线掩盖，中文保留并加括号
const maskMode = ref(false)
const revealed = ref(new Set()) // 已点击揭示的句子索引
const toggleMask = () => {
  maskMode.value = !maskMode.value
  if (!maskMode.value) revealed.value = new Set()
}
const onStoryClick = (e) => {
  if (!maskMode.value) return
  const el = e.target.closest('.hw-mask')
  if (!el) return
  const idx = Number(el.dataset.idx)
  if (!Number.isInteger(idx)) return
  const s = new Set(revealed.value)
  s.has(idx) ? s.delete(idx) : s.add(idx)
  revealed.value = s
}

const reloadStory = () => {
  story.value = props.deckId ? loadStory(props.deckId) : null
  revealed.value = new Set()
}
reloadStory()
watch(() => props.deckId, reloadStory)

// 词性 + 释义统一包进一对全角括号：（adj. 学术的）
function buildBadge(pos, meaning) {
  if (!pos && !meaning) return ''
  const parts = []
  if (pos) parts.push(`<span class="hw-pos">${pos}</span>`)
  if (meaning) parts.push(`<span class="hw-meaning">${meaning}</span>`)
  return `<span class="hw-badge">（${parts.join(' ')}）</span>`
}

function renderLine(line, idx) {
  let { sentence, word, pos, meaning } = line
  let html = sentence.replace(/\*\*([^*]+)\*\*/g, '$1')
  html = html.replace(/[（(][^)）]*[)）]/, '') // 去掉第一个括号注释（词性+释义），防止与下方拼的释义重复
  if (!word) return html
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`(${escaped})(?=[^A-Za-z]|$)`, 'gi')
  const badge = buildBadge(pos, meaning)
  const meaningParen = meaning ? `（${meaning}）` : '' // 遮挡时只留中文，词性（英文）一并掩盖

  // 遮挡模式：英文变下划线，中文保留并加括号；点击过的句子揭示答案
  if (maskMode.value) {
    const isRevealed = revealed.value.has(idx)
    html = html.replace(re, (match) => {
      if (isRevealed) return `<strong class="hw-word">${match}</strong>${badge}`
      const blank = '_'.repeat(Math.max(4, word.length))
      return `<span class="hw-mask" data-idx="${idx}" title="点击显示">${blank}</span>${meaningParen}`
    })
    return html
  }

  html = html.replace(re, (match) => `<strong class="hw-word">${match}</strong>${badge}`)
  return html
}

const generatePrompt = () => {
  promptText.value = buildStoryPrompt(props.deckName, props.deckWords)
  copied.value = false
  showPromptModal.value = true
}

const copyPrompt = async () => {
  try { await navigator.clipboard.writeText(promptText.value); copied.value = true }
  catch {
    const ta = document.createElement('textarea')
    ta.value = promptText.value; document.body.appendChild(ta); ta.select()
    try { document.execCommand('copy'); copied.value = true } catch {}
    document.body.removeChild(ta)
  }
  setTimeout(() => { copied.value = false }, 2000)
}

const downloadPrompt = () => {
  const blob = new Blob([promptText.value], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = `故事提示词-${props.deckName || '未命名'}.txt`
  a.click(); URL.revokeObjectURL(url)
}

const openImport = () => { importText.value = ''; importError.value = ''; showImportModal.value = true }

const confirmImport = () => {
  if (!importText.value.trim()) { importError.value = '请先粘贴 AI 返回的故事文本'; return }
  if (story.value?.lines?.length > 0) { if (!window.confirm('当前词库已有故事，确定覆盖吗？')) return }
  try {
    const parsed = parseStoryText(importText.value)
    if (!parsed.lines?.length) { importError.value = '解析失败：没有找到有效句子'; return }
    if (!saveStory(props.deckId, parsed)) { importError.value = '保存失败：浏览器存储可能已满'; return }
    story.value = parsed; showImportModal.value = false
  } catch (e) { importError.value = '解析出错：' + (e.message || '未知错误') }
}

const removeStory = () => {
  if (!window.confirm('确定删除当前词库的故事吗？')) return
  deleteStory(props.deckId); story.value = null
}

const hasStory = computed(() => story.value?.lines?.length > 0)
</script>

<template>
  <div class="story-panel">
    <!-- 顶部标题栏 -->
    <div class="story-header-bar">
      <div class="story-title-row">
        <span class="story-icon">📚</span>
        <span class="story-name">{{ deckName }}</span>
        <button class="close-btn" @click="emit('close')" title="关闭故事视图" aria-label="关闭">🔁</button>
      </div>
      <div class="story-actions">
        <button class="btn-prompt" @click="generatePrompt" :disabled="!deckWords.length">📋 复制提示词</button>
        <button class="btn-import" @click="openImport">📥 导入 AI 返回</button>
        <button v-if="hasStory" class="btn-delete" @click="removeStory" title="删除">🗑</button>
        <button v-if="hasStory" class="btn-mask" :class="{ on: maskMode }" @click="toggleMask">{{ maskMode ? '👁 显示原文' : '🙈 遮挡背诵' }}</button>
      </div>
    </div>

    <!-- 连贯故事流 -->
    <div v-if="hasStory" class="story-flow" @click="onStoryClick">
      <div class="story-meta">
        <span v-if="story.style" class="style-tag">{{ story.style }}</span>
        <span class="line-count">{{ story.lines.length }} 句 · {{ story.lines.filter(l=>l.word).length }} 词</span>
      </div>
      <p
        v-for="(line, idx) in story.lines"
        :key="idx"
        class="story-sentence"
        v-html="renderLine(line, idx)"
      ></p>
    </div>

    <!-- 空状态 -->
    <div v-else class="story-empty">
      <div class="empty-icon">📖</div>
      <h2>还没有故事</h2>
      <p>1. 点「📋 复制提示词」发给 AI</p>
      <p>2. AI 返回后点「📥 导入 AI 返回」</p>
    </div>

    <!-- 复制提示词弹窗 -->
    <div v-if="showPromptModal" class="modal-overlay" @click.self="showPromptModal = false">
      <div class="modal">
        <div class="modal-header">
          <h3>发给 AI 的提示词</h3>
          <button class="modal-close" @click="showPromptModal = false">✕</button>
        </div>
        <div class="modal-body">
          <textarea class="prompt-text" readonly :value="promptText"></textarea>
          <div class="modal-actions">
            <button class="btn-secondary" @click="downloadPrompt">⬇ 下载 .txt</button>
            <button class="btn-primary" @click="copyPrompt">
              {{ copied ? '✅ 已复制' : '📋 复制到剪贴板' }}
            </button>
          </div>
          <p class="modal-tip">复制后粘贴到豆包 / 通义 / GPT 等 AI，生成故事后回到这里点「📥 导入 AI 返回」</p>
        </div>
      </div>
    </div>

    <!-- 导入弹窗 -->
    <div v-if="showImportModal" class="modal-overlay" @click.self="showImportModal = false">
      <div class="modal">
        <div class="modal-header">
          <h3>粘贴 AI 返回的故事</h3>
          <button class="modal-close" @click="showImportModal = false">✕</button>
        </div>
        <div class="modal-body">
          <textarea
            v-model="importText"
            class="import-text"
            placeholder="把 AI 返回的完整文本粘贴到这里，例如：&#10;风格：古风武侠微小说&#10;她 **egg**（n.鸡蛋）砸破窗。"
          ></textarea>
          <p v-if="importError" class="error-msg">{{ importError }}</p>
          <div class="modal-actions">
            <button class="btn-secondary" @click="showImportModal = false">取消</button>
            <button class="btn-primary" @click="confirmImport">✅ 解析并导入</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.story-panel {
  display: flex; flex-direction: column; height: 100%;
  padding: 16px; overflow-y: auto; min-height: 0;
  max-width: 600px; margin: 0 auto;
}

/* 顶部标题栏 */
.story-header-bar {
  display: flex; flex-direction: column; gap: 10px;
  padding: 14px 16px; background: var(--surface-2);
  border-radius: var(--r-md); margin-bottom: 14px; flex-shrink: 0;
}
.story-title-row {
  display: flex; align-items: center; gap: 8px;
}
.story-icon { font-size: 18px; }
.story-name { font-weight: 600; color: var(--text); font-size: 15px; flex: 1; }
.close-btn {
  border: none; background: transparent; color: var(--text-2);
  font-size: 18px; cursor: pointer; padding: 2px 8px; border-radius: var(--r-sm);
  transition: all 0.2s;
}
.close-btn:hover { background: var(--border); color: var(--text); }
.story-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.story-actions button {
  padding: 8px 14px; border: none; border-radius: var(--r-sm);
  font-size: 13px; cursor: pointer; font-weight: 600; transition: all 0.2s;
}
.btn-prompt { background: var(--brand-grad); color: white; }
.btn-prompt:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 2px 8px rgba(99,102,241,0.4); }
.btn-prompt:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-import { background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: white; }
.btn-import:hover { transform: translateY(-1px); box-shadow: 0 2px 8px rgba(16,185,129,0.4); }
.btn-delete { background: var(--surface); color: var(--danger); border: 1px solid #fecaca; padding: 8px 10px !important; }
.btn-delete:hover { background: #fef2f2; }
.btn-mask { background: var(--surface); color: var(--text-2); border: 1px solid var(--border); }
.btn-mask:hover { background: var(--surface-2); color: var(--text); }
.btn-mask.on { background: var(--brand-grad); color: #fff; border-color: transparent; }

/* 故事流 */
.story-flow {
  display: flex; flex-direction: column; gap: 12px;
  padding: 20px; background: var(--surface);
  border: 1px solid var(--border); border-radius: var(--r-lg);
  flex: 1; min-height: 0; overflow-y: auto;
}
.story-meta { display: flex; gap: 8px; align-items: center; padding-bottom: 10px; border-bottom: 1px solid var(--border); flex-shrink: 0; }
.style-tag { background: #fef3c7; color: #92400e; padding: 2px 10px; border-radius: 12px; font-size: 12px; }
.line-count { color: var(--text-3); font-size: 12px; margin-left: auto; }
.story-sentence {
  margin: 0; font-size: 16px; line-height: 2;
  color: var(--text); letter-spacing: 0.02em;
}

/* 空状态 */
.story-empty { text-align: center; padding: 60px 20px; color: var(--text-2); }
.story-empty h2 { color: var(--text); font-size: 20px; margin: 0 0 12px; }
.story-empty p { margin: 6px 0; font-size: 14px; }
.empty-icon { font-size: 48px; margin-bottom: 12px; }

/* 英文单词加粗 + 徽章 */
.hw-word { font-weight: 800; font-size: 1.05em; color: var(--text); background: linear-gradient(180deg, transparent 60%, #fef3c7 60%); padding: 0 2px; border-radius: 2px; }
.hw-badge { display: inline-flex; align-items: center; gap: 2px; font-size: 11px; vertical-align: super; margin-left: 2px; white-space: nowrap; }
.hw-pos { color: #92400e; background: #fef3c7; padding: 1px 6px; border-radius: 4px; font-weight: 600; }
.hw-meaning { color: #fff; background: var(--brand); padding: 1px 7px; border-radius: 4px; }

/* 遮挡模式：下划线填空 */
.hw-mask {
  font-family: 'SF Mono', Consolas, monospace;
  font-weight: 700;
  color: var(--brand);
  border-bottom: 2px solid var(--brand);
  padding: 0 2px;
  margin: 0 1px;
  letter-spacing: 1px;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s;
}
.hw-mask:hover { background: var(--brand-soft); }

/* 弹窗 */
.modal-overlay { position: fixed; inset: 0; background: rgba(15,23,42,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000; padding: 20px; }
.modal { background: var(--surface); border-radius: var(--r-lg); width: 100%; max-width: 520px; max-height: 85vh; display: flex; flex-direction: column; box-shadow: var(--shadow-lg); }
.modal-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--border); flex-shrink: 0; }
.modal-header h3 { margin: 0; font-size: 16px; color: var(--text); }
.modal-close { border: none; background: transparent; font-size: 20px; cursor: pointer; color: var(--text-3); line-height: 1; padding: 2px 6px; }
.modal-close:hover { color: var(--text); }
.modal-body { padding: 16px 20px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; }
.prompt-text { width: 100%; min-height: 280px; max-height: 50vh; padding: 12px; border: 1px solid var(--border); border-radius: var(--r-md); font-size: 13px; line-height: 1.6; resize: vertical; background: var(--surface-2); color: var(--text); box-sizing: border-box; font-family: 'SF Mono', Consolas, monospace; }
.import-text { width: 100%; min-height: 220px; max-height: 55vh; padding: 12px; border: 1px solid var(--border); border-radius: var(--r-md); font-size: 14px; line-height: 1.7; resize: vertical; box-sizing: border-box; }
.error-msg { color: var(--danger); font-size: 13px; margin: 0; }
.modal-tip { font-size: 12px; color: var(--text-3); margin: 0; }
.modal-actions { display: flex; gap: 10px; justify-content: flex-end; flex-shrink: 0; }
.btn-primary, .btn-secondary { padding: 10px 20px; border: none; border-radius: var(--r-md); font-size: 14px; cursor: pointer; font-weight: 600; transition: all 0.2s; }
.btn-primary { background: var(--brand-grad); color: white; box-shadow: var(--shadow-sm); }
.btn-primary:hover { transform: translateY(-1px); box-shadow: var(--shadow-md); }
.btn-secondary { background: var(--border); color: var(--text-2); }
.btn-secondary:hover { background: #cbd5e1; }

/* 窄屏适配 */
@media (max-width: 767px) {
  .story-panel { padding: 12px; }
  .story-sentence { font-size: 15px; line-height: 1.9; }
  .hw-badge { font-size: 10px; }
}
</style>
