<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { speak, preloadVoices } from '../utils/speech'
import { fetchWordInfo, getCachedWordInfo, pickPhonetic } from '../utils/dictionary'
import { loadSpeechAccent } from '../utils/storage'
import WordDetailPage from './WordDetailPage.vue'

const props = defineProps({
  words: { type: Array, default: () => [] },
  flashAutoSpeak: { type: Boolean, default: false },
  flashBg: { type: String, default: '' },
  countdown: { type: Boolean, default: true }, // true=5分钟倒计时；false=不限时秒表
  title: { type: String, default: '⚡ 5分钟快闪复习' },
  favorites: { type: Array, default: () => [] } // 记不住的词库，用于显示收藏状态
})

const emit = defineEmits(['exit', 'toggle-favorite'])

const REVIEW_TIME = 5 * 60

const shuffledWords = ref([])
const currentIndex = ref(0)
const isRevealed = ref(false)
const timeLeft = ref(REVIEW_TIME)
const reviewedCount = ref(0)
const timer = ref(null)
const elapsedSeconds = ref(0)   // 本次复习用时（秒），秒表模式与倒计时模式都统计
const stopwatch = ref(null)
const isFinished = ref(false)
const skippedWords = ref([])
const currentRound = ref(1)

const shuffleArray = (array) => {
  const shuffled = [...array]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return shuffled
}

const currentWord = computed(() => {
  if (currentRound.value > 1) {
    return skippedWords.value[currentIndex.value] || {}
  }
  return shuffledWords.value[currentIndex.value] || {}
})

// 当前单词是否已收藏
const isCurrentFavorite = computed(() => {
  const word = (currentWord.value.word || '').toLowerCase()
  if (!word) return false
  return props.favorites.some(w => (w.word || '').toLowerCase() === word)
})

const progress = computed(() => {
  if (shuffledWords.value.length === 0) return '0/0'
  if (currentRound.value > 1) {
    return `${currentIndex.value + 1}/${skippedWords.value.length} (第${currentRound.value}轮)`
  }
  return `${currentIndex.value + 1}/${shuffledWords.value.length}`
})

const timeDisplay = computed(() => {
  const minutes = Math.floor(timeLeft.value / 60)
  const seconds = timeLeft.value % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
})

// 秒表显示 mm:ss
const elapsedDisplay = computed(() => {
  const minutes = Math.floor(elapsedSeconds.value / 60)
  const seconds = elapsedSeconds.value % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
})

// 完成页「本次用时」文案
const elapsedText = computed(() => {
  const minutes = Math.floor(elapsedSeconds.value / 60)
  const seconds = elapsedSeconds.value % 60
  return minutes > 0 ? `${minutes}分${seconds}秒` : `${seconds}秒`
})

const remainingDisplay = computed(() => {
  if (currentRound.value > 1) {
    const remaining = skippedWords.value.length - currentIndex.value - 1
    return remaining > 0 ? `本轮剩余 ${remaining} 个` : ''
  }
  const remaining = shuffledWords.value.length - reviewedCount.value - skippedWords.value.length
  return remaining > 0 ? `跳过 ${remaining} 个待复习` : ''
})

const startTimer = () => {
  if (!props.countdown) return
  timer.value = setInterval(() => {
    timeLeft.value--
    if (timeLeft.value <= 0) {
      finishReview()
    }
  }, 1000)
}

const startStopwatch = () => {
  stopwatch.value = setInterval(() => {
    elapsedSeconds.value++
  }, 1000)
}

const stopTimer = () => {
  if (timer.value) {
    clearInterval(timer.value)
    timer.value = null
  }
  if (stopwatch.value) {
    clearInterval(stopwatch.value)
    stopwatch.value = null
  }
}

// 详情页开关：打开时暂停计时，返回后恢复
const detailOpen = ref(false)

const pauseTimer = () => {
  stopTimer()
}

const resumeTimer = () => {
  if (isFinished.value) return
  if (props.countdown) startTimer()
  startStopwatch()
}

const openDetail = () => {
  if (!currentWord.value.word) return
  detailOpen.value = true
  pauseTimer()
}

const closeDetail = () => {
  detailOpen.value = false
  resumeTimer()
}

const reveal = () => {
  isRevealed.value = true
}

const pronounce = () => speak(currentWord.value.word)

// 只要当前单词一出现（首次加载、认识跳下一个、跳过、进入第二轮）就自动发音
watch(currentWord, (word) => {
  if (props.flashAutoSpeak && word.word) speak(word.word)
}, { immediate: true })

// 音标在线优先：查到就替换，失败时保留本地音标
const onlinePhonetic = ref('')
const phoneticLoading = ref(false)
let phoneticToken = 0
const displayPhonetic = computed(() => onlinePhonetic.value || currentWord.value.phonetic)
const phoneticOf = (word) => pickPhonetic(getCachedWordInfo(word.word), loadSpeechAccent()) || word.phonetic || ''

watch(currentWord, async (word) => {
  const token = ++phoneticToken
  onlinePhonetic.value = ''
  phoneticLoading.value = false
  if (word.word) {
    phoneticLoading.value = !word.phonetic
    const info = await fetchWordInfo(word.word)
    if (token !== phoneticToken) return
    onlinePhonetic.value = pickPhonetic(info, loadSpeechAccent())
    phoneticLoading.value = false
  }
  const list = currentRound.value > 1 ? skippedWords.value : shuffledWords.value
  const nextWord = list[currentIndex.value + 1]
  if (nextWord && nextWord.word) fetchWordInfo(nextWord.word)
}, { immediate: true })

const next = () => {
  reviewedCount.value++
  if (currentRound.value > 1) {
    const currentWordData = currentWord.value
    const index = skippedWords.value.findIndex(w => w.word === currentWordData.word)
    if (index !== -1) {
      skippedWords.value.splice(index, 1)
    }
    if (skippedWords.value.length > 0) {
      if (currentIndex.value >= skippedWords.value.length) {
        currentIndex.value = 0
      }
      isRevealed.value = false
    } else {
      finishReview()
    }
  } else {
    moveToNext()
  }
}

const moveToNext = () => {
  const isSecondRound = currentRound.value > 1
  const currentList = isSecondRound ? skippedWords.value : shuffledWords.value

  if (currentIndex.value < currentList.length - 1) {
    currentIndex.value++
    isRevealed.value = false
  } else if (skippedWords.value.length > 0) {
    currentRound.value++
    currentIndex.value = 0
    isRevealed.value = false
  } else {
    finishReview()
  }
}

const skip = () => {
  if (currentRound.value === 1) {
    const currentWordData = currentWord.value
    if (currentWordData.word) {
      if (!skippedWords.value.find(w => w.word === currentWordData.word)) {
        skippedWords.value.push(currentWordData)
      }
    }
  }
  moveToNext()
}

const finishReview = () => {
  stopTimer()
  isFinished.value = true
}

const exit = () => {
  stopTimer()
  emit('exit')
}

onMounted(() => {
  shuffledWords.value = shuffleArray(props.words)
  startTimer()
  startStopwatch()
  preloadVoices()
})

onUnmounted(() => {
  stopTimer()
})
</script>

<template>
  <div class="flash-review" :style="flashBg ? { backgroundImage: `url(${flashBg})`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}">
    <div class="flash-header">
      <h2>{{ title }}</h2>
      <div class="flash-progress">
        <span class="progress-text">{{ progress }}</span>
        <span class="remaining-text">{{ remainingDisplay }}</span>
      </div>
    </div>

    <div class="phase-info">
      <div class="phase-title">{{ isFinished ? '复习完成' : (currentRound > 1 ? `第${currentRound}轮复习` : '快速默念') }}</div>
      <div class="phase-desc">{{ isFinished ? '恭喜完成今日复习！' : '遮住中文，看音标想意思' }}</div>
    </div>

    <div class="flash-content" v-if="!isFinished">
      <div class="word-display">
        <h1 class="main-word clickable" @click="openDetail" title="点击查看详细页">{{ currentWord.word }}</h1>
        <p class="phonetic">{{ displayPhonetic || (phoneticLoading ? '音标加载中…' : '') }}</p>
        <p class="detail-tip">点击单词查看详细页</p>
        <button class="speak-btn" @click="pronounce" title="播放发音" aria-label="播放发音">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M11 5 6 9H3v6h3l5 4V5z" />
            <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            <path d="M18.5 5.5a9 9 0 0 1 0 13" />
          </svg>
        </button>
        <button
          class="fav-btn"
          :class="{ active: isCurrentFavorite }"
          @click="emit('toggle-favorite', currentWord)"
          :title="isCurrentFavorite ? '取消收藏' : '加入记不住的词库'"
          :aria-label="isCurrentFavorite ? '取消收藏' : '加入记不住的词库'"
        >{{ isCurrentFavorite ? '⭐' : '☆' }}</button>
      </div>

      <div class="reveal-card" @click="reveal" v-if="!isRevealed">
        <span class="reveal-hint">点击显示核心义</span>
      </div>

      <div class="meaning-card" v-else>
        <p class="core-meaning">{{ currentWord.core }}</p>
      </div>
    </div>

    <div class="flash-content finish-section" v-else>
      <div class="finish-icon">🎉</div>
      <div class="finish-title">复习完成！</div>
      <div class="finish-stats">
        <div class="stat-item">
          <span class="stat-value">{{ reviewedCount }}</span>
          <span class="stat-label">复习单词数</span>
        </div>
        <div class="stat-item">
          <span class="stat-value round">{{ currentRound }}</span>
          <span class="stat-label">复习轮数</span>
        </div>
        <div class="stat-item">
          <span class="stat-value" style="font-size: clamp(20px, 4vh, 32px)">{{ elapsedText }}</span>
          <span class="stat-label">本次用时</span>
        </div>
      </div>

      <div class="unlearned-section" v-if="skippedWords.length > 0">
        <div class="unlearned-title">📝 未掌握单词（{{ skippedWords.length }}个）</div>
        <div class="unlearned-list">
          <div class="unlearned-item" v-for="word in skippedWords" :key="word.word">
            <span class="unlearned-word">{{ word.word }}</span>
            <span class="unlearned-phonetic">{{ phoneticOf(word) }}</span>
            <span class="unlearned-core">{{ word.core }}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="flash-footer">
      <div class="timer-display">
        <span class="timer-icon">⏱️</span>
        <span class="timer-value">{{ countdown ? timeDisplay : `已用 ${elapsedDisplay}` }}</span>
      </div>
      <div class="action-buttons" v-if="!isFinished">
        <button class="btn-next" @click="next">认识 ✓</button>
        <button class="btn-skip" @click="skip">跳过</button>
        <button class="btn-finish" @click="finishReview">结束复习</button>
        <button class="btn-exit" @click="exit">退出</button>
      </div>
      <div class="action-buttons" v-else>
        <button class="btn-exit big" @click="exit">返回主页</button>
      </div>
    </div>

    <!-- 只读单词详细页（覆盖快闪内容） -->
    <div class="detail-screen" v-if="detailOpen">
      <WordDetailPage
        readonly
        :word="currentWord"
        :phonetic="displayPhonetic"
        :phonetic-loading="phoneticLoading"
        :is-favorite="isCurrentFavorite"
        :counter="progress"
        @close="closeDetail"
        @speak="pronounce"
        @toggle-favorite="emit('toggle-favorite', currentWord)"
      />
    </div>
  </div>
</template>

<style scoped>
.flash-review {
  position: fixed;
  inset: 0;
  /* 手机浏览器用动态视口高度，避免 100vh 大于可见区域导致底部按钮被裁切 */
  height: 100vh;
  height: 100dvh;
  background: var(--brand-grad);
  color: white;
  padding: var(--fw-pad);
  padding-bottom: calc(var(--fw-pad) + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  z-index: 1000;
  /* 根不滚动，超长内容交给 .flash-content 内部滚动 */
  overflow: hidden;

  /* 尺寸变量：按视口高度分档覆盖（见文件末尾） */
  --fw-pad: 20px;
  --fw-gap: 24px;
  --fw-word: 48px;
  --fw-phonetic: 20px;
  --fw-title: 24px;
  --fw-desc: 14px;
  --fw-reveal-y: 32px;
  --fw-reveal-x: 50px;
  --fw-btn-pad-y: 12px;
  --fw-btn-pad-x: 24px;
  --fw-btn-font: 16px;
  --fw-footer-gap: 16px;
}

.flash-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: var(--fw-gap);
}

.flash-header h2 {
  font-size: 20px;
  font-weight: 600;
  margin: 0;
}

.flash-progress {
  display: flex;
  align-items: center;
  gap: 12px;
}

.progress-text {
  font-size: 16px;
  font-weight: 600;
}

.remaining-text {
  font-size: 14px;
  opacity: 0.8;
  background: rgba(255, 255, 255, 0.15);
  padding: 4px 10px;
  border-radius: var(--r-md);
}

.phase-info {
  text-align: center;
  margin-bottom: var(--fw-gap);
}

.phase-title {
  font-size: var(--fw-title);
  font-weight: 700;
  margin-bottom: 8px;
}

.phase-desc {
  font-size: var(--fw-desc);
  opacity: 0.9;
}

.flash-content {
  flex: 1;
  min-height: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  /* 释义过长 / 完成页列表过长时仅此处滚动 */
  overflow-y: auto;
  overscroll-behavior: contain;
}

.word-display {
  text-align: center;
  margin-bottom: var(--fw-gap);
}

.main-word {
  font-size: var(--fw-word);
  font-weight: 700;
  margin: 0 0 calc(var(--fw-gap) / 2) 0;
}

.main-word.clickable {
  cursor: pointer;
  transition: opacity 0.2s ease;
}

.main-word.clickable:hover {
  opacity: 0.85;
}

.detail-tip {
  font-size: 12px;
  opacity: 0.65;
  margin: 6px 0 0;
}

.phonetic {
  font-size: var(--fw-phonetic);
  opacity: 0.9;
  margin: 0;
}

.speak-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-top: calc(var(--fw-gap) / 2);
  padding: 6px 14px;
  border: 1px solid rgba(255, 255, 255, 0.4);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  cursor: pointer;
  transition: background 0.2s ease, transform 0.1s ease;
}

.speak-btn:hover {
  background: rgba(255, 255, 255, 0.25);
}

.speak-btn:active {
  transform: scale(0.95);
}

/* 收藏按钮（与发音按钮同风格） */
.fav-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-top: calc(var(--fw-gap) / 2);
  margin-left: 8px;
  padding: 6px 14px;
  border: 1px solid rgba(255, 255, 255, 0.4);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  font-size: 16px;
  cursor: pointer;
  transition: background 0.2s ease, transform 0.1s ease;
}

.fav-btn:hover {
  background: rgba(255, 255, 255, 0.25);
}

.fav-btn.active {
  border-color: #fbbf24;
  background: rgba(251, 191, 36, 0.3);
}

.fav-btn:active {
  transform: scale(0.95);
}

.reveal-card {
  background: rgba(255, 255, 255, 0.15);
  border: 2px dashed rgba(255, 255, 255, 0.5);
  border-radius: var(--r-xl);
  padding: var(--fw-reveal-y) var(--fw-reveal-x);
  cursor: pointer;
  transition: all 0.2s ease;
}

.reveal-card:hover {
  background: rgba(255, 255, 255, 0.2);
  transform: scale(1.02);
}

.reveal-hint {
  font-size: calc(var(--fw-phonetic) * 0.9);
  opacity: 0.9;
}

.meaning-card {
  background: var(--surface);
  color: var(--text);
  border-radius: var(--r-xl);
  box-shadow: var(--shadow-lg);
  padding: 20px 28px;
  max-width: 400px;
  text-align: center;
}

.core-meaning {
  font-size: 18px;
  margin: 0;
  line-height: 1.6;
}

.finish-section {
  text-align: center;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.finish-icon {
  font-size: clamp(44px, 9vh, 80px);
  margin-bottom: 16px;
}

.finish-title {
  font-size: clamp(22px, 4.5vh, 32px);
  font-weight: 700;
  margin-bottom: 20px;
}

.finish-stats {
  display: flex;
  gap: clamp(20px, 5vw, 40px);
  justify-content: center;
  margin-bottom: 20px;
}

.stat-item {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.stat-value {
  font-size: clamp(32px, 6vh, 48px);
  font-weight: 700;
}

.stat-value.round {
  color: #fbbf24;
}

.stat-label {
  font-size: 14px;
  opacity: 0.8;
  margin-top: 4px;
}

.unlearned-section {
  background: rgba(255, 255, 255, 0.1);
  border-radius: var(--r-xl);
  padding: 20px;
  width: 100%;
  max-width: 500px;
  margin-top: 20px;
}

.unlearned-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 16px;
  text-align: center;
}

.unlearned-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.unlearned-item {
  display: flex;
  align-items: center;
  gap: 12px;
  background: rgba(255, 255, 255, 0.1);
  border-radius: var(--r-md);
  padding: 10px 15px;
}

.unlearned-word {
  font-size: 18px;
  font-weight: 600;
  min-width: 100px;
}

.unlearned-phonetic {
  font-size: 14px;
  opacity: 0.8;
  min-width: 120px;
}

.unlearned-core {
  font-size: 14px;
  flex: 1;
  text-align: left;
}

.flash-footer {
  flex: 0 0 auto;
  margin-top: 0;
  padding-bottom: 0;
}

.timer-display {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-bottom: var(--fw-footer-gap);
}

.timer-icon {
  font-size: 18px;
}

.timer-value {
  font-size: 20px;
  font-weight: 600;
}

.action-buttons {
  display: flex;
  flex-wrap: nowrap;
  gap: 8px;
  width: 100%;
  max-width: 640px;
  margin: 0 auto;
}

.action-buttons button {
  flex: 1 1 0;
  min-width: 0;
  padding: var(--fw-btn-pad-y) 6px;
  border: none;
  border-radius: var(--r-md);
  font-size: var(--fw-btn-font);
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.2s ease;
}

.btn-next {
  background: var(--success);
  color: white;
  font-weight: 600;
}

.btn-next:hover {
  background: #059669;
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
}

.btn-skip {
  background: rgba(255, 255, 255, 0.2);
  color: white;
}

.btn-skip:hover {
  background: rgba(255, 255, 255, 0.3);
}

.btn-finish {
  background: var(--accent-story);
  color: white;
  font-weight: 600;
}

.btn-finish:hover {
  background: #d97706;
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
}

.btn-exit {
  background: rgba(255, 255, 255, 0.2);
  color: white;
}

.btn-exit:hover {
  background: rgba(255, 255, 255, 0.3);
}

.btn-exit.big {
  padding: 16px 48px;
  font-size: 18px;
}

/* 只读详细页覆盖层：浅色背景，补齐详细页所需尺寸变量 */
.detail-screen {
  position: fixed;
  inset: 0;
  z-index: 10;
  background: var(--bg);
  color: var(--text);
  overflow-y: auto;
  padding: 20px;
  padding-bottom: calc(20px + env(safe-area-inset-bottom));
  --word-size: 32px;
  --block-gap: 10px;
  --mode-btn: 40px;
  --nav-btn-pad: 12px;
}

@media (max-height: 760px) {
  .detail-screen {
    --word-size: 28px;
    --block-gap: 8px;
  }
}

/* 高度分档：压缩字号与间距，保证底部按钮完整可见 */
@media (max-height: 760px) {
  .flash-review {
    --fw-gap: 16px;
    --fw-word: 38px;
    --fw-phonetic: 17px;
    --fw-title: 20px;
    --fw-reveal-y: 20px;
    --fw-reveal-x: 36px;
    --fw-footer-gap: 10px;
    --fw-btn-pad-y: 10px;
  }
}

@media (max-height: 560px) {
  .flash-review {
    --fw-pad: 10px;
    --fw-gap: 8px;
    --fw-word: 26px;
    --fw-phonetic: 14px;
    --fw-title: 16px;
    --fw-desc: 12px;
    --fw-reveal-y: 12px;
    --fw-reveal-x: 28px;
    --fw-footer-gap: 6px;
    --fw-btn-pad-y: 8px;
    --fw-btn-font: 13px;
    padding: var(--fw-pad);
    padding-bottom: calc(var(--fw-pad) + env(safe-area-inset-bottom));
  }

  .phase-desc {
    display: none;
  }

  .flash-header {
    margin-bottom: 4px;
  }

  .finish-section {
    justify-content: flex-start;
  }
}

/* 窄屏手机 */
@media (max-width: 420px) {
  .flash-header h2 {
    font-size: 16px;
  }

  .remaining-text {
    font-size: 12px;
    padding: 3px 8px;
  }

  .action-buttons button {
    font-size: 13px;
  }

  .unlearned-word {
    min-width: 72px;
  }

  .unlearned-phonetic {
    min-width: 0;
  }
}
</style>