<script setup>
import { ref, computed, watch } from 'vue'
import { buildStoryPrompt, parseStoryText } from '../utils/story'
import { loadStory, saveStory, deleteStory } from '../utils/storage'

const props = defineProps({
  deckId: { type: String, default: '' },
  deckName: { type: String, default: '' },
  deckWords: { type: Array, default: () => [] }
})

// 当前词库的故事（从 localStorage 读）
const story = ref(null)

// 弹窗开关
const showPromptModal = ref(false)
const showImportModal = ref(false)

// 弹窗内状态
const promptText = ref('')
const importText = ref('')
const copied = ref(false)
const importError = ref('')

// 词库切换时重新加载故事
const reloadStory = () => {
  story.value = props.deckId ? loadStory(props.deckId) : null
}
reloadStory()
watch(() => props.deckId, reloadStory)

// 把一行句子渲染成带高亮 + 徽章的 HTML
// 清理 markdown **word** 和末尾的括号对，再加粗目标英文词
function renderLine(line) {
  let { sentence, word, pos, meaning } = line
  // 1) 清理 markdown 加粗标记
  let html = sentence.replace(/\*\*([^*]+)\*\*/g, '$1')
  // 2) 清理末尾的 "(n.鸡蛋)" 或 "（n.鸡蛋）" 式括号，避免双重显示
  html = html.replace(/[（(][^)）]*[)）]\s*[。.,!?！？]?$/, '')
  // 3) 如果有目标英文词，加粗它
  if (word) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(${escaped})(?=[^A-Za-z]|$)`, 'gi')
    html = html.replace(re, (match) => {
      const badge = (pos || meaning)
        ? `<span class="hw-badge">${pos ? `<span class="hw-pos">${pos}</span>` : ''}${meaning ? `<span class="hw-meaning">${meaning}</span>` : ''}</span>`
        : ''
      return `<strong class="hw-word">${match}</strong>${badge}`
    })
  }
  return html
}

// 生成提示词
const generatePrompt = () => {
  promptText.value = buildStoryPrompt(props.deckName, props.deckWords)
  copied.value = false
  showPromptModal.value = true
}

// 复制到剪贴板
const copyPrompt = async () => {
  try {
    await navigator.clipboard.writeText(promptText.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = promptText.value
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand('copy'); copied.value = true } catch {}
    document.body.removeChild(ta)
    setTimeout(() => { copied.value = false }, 2000)
  }
}

// 下载为 txt
const downloadPrompt = () => {
  const blob = new Blob([promptText.value], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `故事提示词-${props.deckName || '未命名'}.txt`
  a.click()
  URL.revokeObjectURL(url)
}

// 打开导入弹窗
const openImport = () => {
  importText.value = ''
  importError.value = ''
  showImportModal.value = true
}

// 解析并导入
const confirmImport = () => {
  if (!importText.value.trim()) {
    importError.value = '请先粘贴 AI 返回的故事文本'
    return
  }
  if (story.value && story.value.lines && story.value.lines.length > 0) {
    if (!window.confirm('当前词库已有故事，确定覆盖吗？')) return
  }
  try {
    const parsed = parseStoryText(importText.value)
    if (!parsed.lines || parsed.lines.length === 0) {
      importError.value = '解析失败：没有找到有效句子'
      return
    }
    const ok = saveStory(props.deckId, parsed)
    if (!ok) { importError.value = '保存失败：浏览器存储可能已满'; return }
    story.value = parsed
    showImportModal.value = false
  } catch (e) {
    importError.value = '解析出错：' + (e.message || '未知错误')
  }
}

// 删除当前故事
const removeStory = () => {
  if (!window.confirm('确定删除当前词库的故事吗？')) return
  deleteStory(props.deckId)
  story.value = null
}

const hasStory = computed(() => story.value?.lines?.length > 0)
</script>

<template>
  <div class="story-page">
    <!-- 顶部操作区 -->
    <div class="action-bar">
      <button class="btn-prompt" @click="generatePrompt" :disabled="!deckWords.length">📋 复制提示词</button>
      <button class="btn-import" @click="openImport">📥 导入 AI 返回</button>
    </div>

    <!-- 空状态 -->
    <div v-if="!hasStory" class="empty-state">
      <div class="empty-icon">📖</div>
      <h2>还没有故事</h2>
      <p>两步搞定：</p>
      <ol class="steps">
        <li><strong>点击「📋 复制提示词」</strong> → 拿到发给 AI 的完整模板</li>
        <li>粘贴到豆包 / 通义等 AI，生成故事后 <strong>点击「📥 导入 AI 返回」</strong></li>
      </ol>
      <p class="hint">AI 会把当前词库 {{ deckWords.length }} 个单词编成一个连贯的小故事，帮你语境记忆。</p>
      <button class="btn-prompt big" @click="generatePrompt" :disabled="!deckWords.length">📋 先生成提示词</button>
    </div>

    <!-- 连贯故事展示 -->
    <div v-else class="story-container">
      <div class="story-header">
        <div class="deck-tag">📚 {{ deckName }}</div>
        <div v-if="story.style" class="style-tag">{{ story.style }}</div>
        <div class="line-count">{{ story.lines.length }} 句 · {{ story.lines.filter(l=>l.word).length }} 词</div>
        <button class="btn-delete" @click="removeStory" title="删除这个故事">🗑 删除</button>
      </div>

      <div class="story-flow">
        <p
          v-for="(line, idx) in story.lines"
          :key="idx"
          class="story-sentence"
          v-html="renderLine(line)"
        ></p>
      </div>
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
          <p class="modal-tip">复制后粘贴到豆包 / 通义 / GPT 等 AI，等它生成故事后回到这里点「📥 导入 AI 返回」</p>
        </div>
      </div>
    </div>

    <!-- 导入 AI 返回弹窗 -->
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
            placeholder="把 AI 返回的完整文本粘贴到这里，例如：&#10;风格：古风武侠微小说&#10;她 **egg**（n.鸡蛋）砸破窗。&#10;骑士 **sword**（n.剑）出鞘。"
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
.story-page {
  display: flex; flex-direction: column; height: 100%;
  max-width: 560px; margin: 0 auto; padding: 16px;
  overflow-y: auto; min-height: 0;
}

/* 顶部操作区 */
.action-bar { display: flex; gap: 10px; margin-bottom: 16px; flex-shrink: 0; }
.action-bar button {
  flex: 1; padding: 12px 16px; border: none; border-radius: 10px;
  font-size: 14px; cursor: pointer; transition: all 0.2s; font-weight: 600;
}
.btn-prompt { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; }
.btn-prompt:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(102,126,234,0.4); }
.btn-prompt:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-import { background: linear-gradient(135deg, #11998e 0%, #38ef7d 100%); color: white; }
.btn-import:hover { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(17,153,142,0.4); }
.btn-prompt.big { flex: none; padding: 14px 28px; font-size: 15px; margin-top: 12px; }

/* 空状态 */
.empty-state { text-align: center; padding: 40px 20px; color: #666; }
.empty-icon { font-size: 56px; margin-bottom: 16px; }
.empty-state h2 { color: #2c3e50; font-size: 22px; margin: 0 0 12px; }
.empty-state p { margin: 8px 0; font-size: 14px; }
.steps { text-align: left; max-width: 380px; margin: 16px auto 8px; padding-left: 20px; line-height: 1.8; font-size: 14px; }
.steps li strong { color: #2c3e50; }
.hint { font-size: 13px; color: #999; background: #f8f9fa; padding: 10px 14px; border-radius: 8px; margin-top: 12px; }

/* 故事展示 */
.story-container { flex: 1; overflow-y: auto; min-height: 0; }
.story-header {
  display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
  padding: 12px 14px; background: #f8f9fa; border-radius: 10px; margin-bottom: 14px;
}
.deck-tag { font-weight: 600; color: #2c3e50; font-size: 14px; }
.style-tag { background: #fff3cd; color: #856404; padding: 2px 10px; border-radius: 20px; font-size: 12px; }
.line-count { color: #999; font-size: 12px; margin-left: auto; }
.btn-delete { border: none; background: transparent; color: #c0392b; cursor: pointer; font-size: 13px; padding: 4px 8px; }
.btn-delete:hover { background: #fdf2f2; border-radius: 6px; }

/* 连贯故事流 */
.story-flow {
  display: flex; flex-direction: column; gap: 14px;
  padding: 22px 20px; background: #fff;
  border: 1px solid #e9ecef; border-radius: 12px;
}
.story-sentence {
  margin: 0; font-size: 16px; line-height: 2;
  color: #2c3e50; letter-spacing: 0.02em;
}

/* 英文单词加粗 + 徽章 */
.hw-word {
  font-weight: 800; font-size: 1.05em; color: #2c3e50;
  background: linear-gradient(180deg, transparent 60%, #fff3cd 60%);
  padding: 0 2px; border-radius: 2px;
}
.hw-badge {
  display: inline-flex; align-items: center; gap: 2px;
  font-size: 11px; vertical-align: super; margin-left: 2px; white-space: nowrap;
}
.hw-pos { color: #856404; background: #fff3cd; padding: 1px 6px; border-radius: 4px; font-weight: 600; }
.hw-meaning { color: #fff; background: #667eea; padding: 1px 7px; border-radius: 4px; }

/* 弹窗 */
.modal-overlay {
  position: fixed; inset: 0; background: rgba(0,0,0,0.5);
  display: flex; align-items: center; justify-content: center; z-index: 1000; padding: 20px;
}
.modal {
  background: #fff; border-radius: 14px; width: 100%; max-width: 520px;
  max-height: 85vh; display: flex; flex-direction: column;
  box-shadow: 0 20px 60px rgba(0,0,0,0.3);
}
.modal-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid #eee; flex-shrink: 0; }
.modal-header h3 { margin: 0; font-size: 16px; color: #2c3e50; }
.modal-close { border: none; background: transparent; font-size: 20px; cursor: pointer; color: #999; line-height: 1; padding: 2px 6px; }
.modal-close:hover { color: #2c3e50; }
.modal-body { padding: 16px 20px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; }
.prompt-text {
  width: 100%; min-height: 280px; max-height: 50vh; padding: 12px;
  border: 1px solid #e0e0e0; border-radius: 8px; font-size: 13px; line-height: 1.6;
  resize: vertical; background: #f8f9fa; color: #333; box-sizing: border-box;
  font-family: 'SF Mono', Consolas, monospace;
}
.import-text {
  width: 100%; min-height: 220px; max-height: 55vh; padding: 12px;
  border: 1px solid #ddd; border-radius: 8px; font-size: 14px; line-height: 1.7;
  resize: vertical; box-sizing: border-box;
}
.error-msg { color: #c0392b; font-size: 13px; margin: 0; }
.modal-tip { font-size: 12px; color: #999; margin: 0; }
.modal-actions { display: flex; gap: 10px; justify-content: flex-end; flex-shrink: 0; }
.btn-primary, .btn-secondary { padding: 10px 20px; border: none; border-radius: 8px; font-size: 14px; cursor: pointer; font-weight: 600; transition: all 0.2s; }
.btn-primary { background: #2c3e50; color: white; }
.btn-primary:hover { background: #34495e; }
.btn-secondary { background: #f0f0f0; color: #666; }
.btn-secondary:hover { background: #e0e0e0; }

/* 窄屏适配 */
@media (max-width: 767px) {
  .story-page { padding: 12px; }
  .story-sentence { font-size: 15px; line-height: 1.9; }
  .hw-badge { font-size: 10px; }
  .line-count { margin-left: 0; width: 100%; }
}
</style>
