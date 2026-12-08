<script setup>
import VocabCard from './VocabCard.vue'

// 单词详细页：展示音标、核心义、用法/考点、线索、例句
const props = defineProps({
  word: { type: Object, default: () => ({}) },
  phonetic: { type: String, default: '' },
  phoneticLoading: { type: Boolean, default: false },
  mode: { type: Number, default: 0 },
  modeTips: { type: Object, default: () => ({}) },
  hasExamples: { type: Boolean, default: false },
  autoJumpDelay: { type: Number, default: 1 },
  counter: { type: String, default: '' },
  hasPrev: { type: Boolean, default: false },
  hasNext: { type: Boolean, default: false },
  isFavorite: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false } // 只读信息页：隐藏模式按钮与翻页
})

const emit = defineEmits(['close', 'prev', 'next', 'speak', 'answer', 'set-mode', 'set-auto-jump-delay', 'toggle-favorite'])
</script>

<template>
  <div class="word-detail">
    <!-- 顶部：返回 + 单词 + 发音 + 计数 -->
    <div class="detail-top">
      <button class="back-btn" @click="emit('close')">← 返回</button>
      <div class="detail-word-line">
        <h1 class="detail-word">{{ word.word }}</h1>
        <button class="speak-btn" @click="emit('speak')" title="播放发音" aria-label="播放发音">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M11 5 6 9H3v6h3l5 4V5z" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            <path d="M18.5 5.5a9 9 0 0 1 0 13" />
          </svg>
        </button>
        <button
          class="fav-btn"
          :class="{ active: isFavorite }"
          @click="emit('toggle-favorite')"
          :title="isFavorite ? '取消收藏' : '加入记不住的词库'"
          :aria-label="isFavorite ? '取消收藏' : '加入记不住的词库'"
        >{{ isFavorite ? '⭐' : '☆' }}</button>
      </div>
      <div class="detail-counter">{{ counter }}</div>
    </div>

    <!-- 词条信息 -->
    <VocabCard
      v-if="phonetic || phoneticLoading"
      label="音标"
      :content="phonetic || '加载中…'"
      :default-visible="true"
      :mode-key="mode"
    />
    <VocabCard v-if="word.core" label="核心义" :content="word.core" :default-visible="readonly || mode === 0" :mode-key="mode" />
    <VocabCard v-if="word.usage" label="用法 / 考点" :content="word.usage" :default-visible="readonly || mode === 0" :mode-key="mode" />
    <VocabCard v-if="word.clue" label="线索" :content="word.clue" :default-visible="readonly || mode === 0" :mode-key="mode" />
    <VocabCard
      v-if="word.example"
      label="例句"
      :example="word.example"
      :default-visible="true"
      :mode-key="mode"
      :cloze-word="word.word"
      :is-cloze-mode="!readonly && mode === 4"
      :is-quiz-mode="!readonly && mode === 3"
      :auto-jump-delay="autoJumpDelay"
      @answer="emit('answer', $event)"
    />

    <!-- 模式切换（只读模式隐藏） -->
    <template v-if="!readonly">
      <div class="mode-buttons">
        <button
          v-for="n in [0, 4, 3]"
          :key="n"
          :class="{ active: mode === n }"
          :title="n !== 0 && !hasExamples ? '当前词库没有例句' : modeTips[n]"
          :aria-label="n !== 0 && !hasExamples ? '当前词库没有例句' : modeTips[n]"
          :disabled="n !== 0 && !hasExamples"
          @click="emit('set-mode', n)"
        >
          {{ n }}
        </button>
      </div>
      <p class="mode-tip">{{ modeTips[mode] }}</p>

      <div class="auto-jump-setting" v-if="mode === 3">
        <span class="setting-label">自动跳转：</span>
        <select class="delay-select" :value="autoJumpDelay" @change="emit('set-auto-jump-delay', Number($event.target.value))">
          <option :value="0">关闭</option>
          <option :value="1">1秒</option>
          <option :value="2">2秒</option>
          <option :value="3">3秒</option>
          <option :value="5">5秒</option>
        </select>
      </div>

      <!-- 翻页 -->
      <div class="nav-buttons">
        <button @click="emit('prev')" :disabled="!hasPrev">上一个</button>
        <button @click="emit('next')" :disabled="!hasNext">下一个</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.word-detail {
  padding-bottom: 8px;
}

.detail-top {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: var(--block-gap);
}

.back-btn {
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  background: var(--surface);
  color: var(--text-2);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s ease;
  flex-shrink: 0;
}

.back-btn:hover {
  border-color: var(--brand);
  color: var(--brand);
}

.detail-word-line {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.detail-word {
  margin: 0;
  font-size: var(--word-size);
  font-weight: 700;
  color: var(--text);
  text-align: center;
  word-break: break-word;
}

.detail-counter {
  color: var(--text-3);
  font-size: 14px;
  white-space: nowrap;
  flex-shrink: 0;
}

.speak-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--brand);
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.2s ease, transform 0.1s ease;
}

.speak-btn:hover {
  background: var(--brand-soft);
}

.speak-btn:active {
  transform: scale(0.92);
}

/* 收藏按钮 */
.fav-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--text-3);
  font-size: 20px;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.2s ease, transform 0.1s ease, color 0.2s ease;
}

.fav-btn:hover {
  background: var(--brand-soft);
}

.fav-btn.active {
  color: #f59e0b;
}

.fav-btn:active {
  transform: scale(0.92);
}

.mode-buttons {
  display: flex;
  gap: 8px;
  justify-content: center;
  margin-bottom: var(--block-gap);
}

.mode-buttons button {
  width: var(--mode-btn);
  height: var(--mode-btn);
  border: 1.5px solid var(--border);
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--text-2);
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
}

.mode-buttons button.active {
  background: var(--brand-grad);
  border-color: transparent;
  color: #fff;
  box-shadow: var(--shadow-md);
}

.mode-buttons button:hover {
  border-color: var(--brand);
}

.mode-buttons button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  border-color: var(--border);
}

.mode-tip {
  color: var(--text-3);
  font-size: 13px;
  text-align: center;
  margin: calc(var(--block-gap) * -0.6) 0 var(--block-gap);
}

.auto-jump-setting {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: center;
  margin-bottom: var(--block-gap);
}

.setting-label {
  font-size: 14px;
  color: var(--text-2);
}

.delay-select {
  padding: 8px 12px;
  border: 1.5px solid var(--border);
  border-radius: var(--r-md);
  background: var(--surface);
  font-size: 14px;
  cursor: pointer;
  outline: none;
}

.delay-select:focus {
  border-color: var(--brand);
}

.nav-buttons {
  display: flex;
  gap: 16px;
  margin-top: var(--block-gap);
}

.nav-buttons button {
  flex: 1;
  padding: var(--nav-btn-pad) 20px;
  border: none;
  border-radius: var(--r-md);
  background: var(--brand-grad);
  color: #fff;
  font-size: 16px;
  cursor: pointer;
  transition: all 0.2s ease;
  box-shadow: var(--shadow-sm);
}

.nav-buttons button:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: var(--shadow-md);
}

.nav-buttons button:disabled {
  background: #cbd5e1;
  cursor: not-allowed;
  box-shadow: none;
}

/* 窄屏：计数换行居中，避免挤压单词 */
@media (max-width: 767px) {
  .detail-top {
    flex-wrap: wrap;
  }

  .detail-counter {
    width: 100%;
    text-align: center;
    order: 3;
  }

  .speak-btn {
    width: 32px;
    height: 32px;
  }
}
</style>
