<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import VocabCard from './components/VocabCard.vue'
import WordDetailPage from './components/WordDetailPage.vue'
import FlashReview from './components/FlashReview.vue'
import SettingsPage from './components/SettingsPage.vue'
import StoryPanel from './components/StoryPanel.vue'
import FavoritesPanel from './components/FavoritesPanel.vue'
import { speak, isSpeechSupported, preloadVoices } from './utils/speech'
import { fetchWordInfo, pickPhonetic } from './utils/dictionary'
import { normalizeDeck } from './utils/normalize'
import { parseFile } from './utils/parser'
import { exportDeckJson, exportDeckXlsx } from './utils/export'
import {
  loadDecks, saveDecks, loadLastDeckId, saveLastDeckId,
  loadAutoSpeak, saveAutoSpeak,
  loadFlashAutoSpeak, saveFlashAutoSpeak,
  loadFlashBg,
  loadBatchSizes, saveBatchSizes,
  loadSidebarWidth, saveSidebarWidth,
  loadSpeechAccent,
  loadStory, saveStory,
  loadFavorites, saveFavorites
} from './utils/storage'
import vocabulary from './data/vocabulary.json'

const groups = ref([])
const currentGroupId = ref('')
const currentIndex = ref(0)
const deckWords = ref([])              // 整个词库的全部单词
const currentMode = ref(0)
const currentBatchIndex = ref(0)       // 当前组，0 起
const batchSizeMap = ref(loadBatchSizes())
const showExportMenu = ref(false)

// 组号栏拖拽灵敏度：数值越大，同样的鼠标位移滚动越多（建议 1.0 - 2.5）
const DRAG_SENSITIVITY = 1.5

// 侧栏宽度拖拽范围
const SIDEBAR_MIN = 180
const SIDEBAR_MAX = 420
const sidebarWidth = ref(loadSidebarWidth())
let resizeStartX = 0
let resizeStartWidth = 0

const startResize = (event) => {
  resizeStartX = event.clientX
  resizeStartWidth = sidebarWidth.value
  document.body.classList.add('col-resizing')
  window.addEventListener('pointermove', onResizeMove)
  window.addEventListener('pointerup', stopResize)
}

const onResizeMove = (event) => {
  const next = resizeStartWidth + (event.clientX - resizeStartX)
  sidebarWidth.value = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, next))
}

const stopResize = () => {
  document.body.classList.remove('col-resizing')
  window.removeEventListener('pointermove', onResizeMove)
  window.removeEventListener('pointerup', stopResize)
  saveSidebarWidth(sidebarWidth.value)
}

const DEFAULT_BATCH_SIZE = 10
const MAX_BATCH_SIZE = 200

// 当前词库的每组单词数
const batchSize = computed(() => {
  const size = Number(batchSizeMap.value[currentGroupId.value])
  if (!Number.isFinite(size) || size <= 0) return DEFAULT_BATCH_SIZE
  return Math.min(MAX_BATCH_SIZE, Math.floor(size))
})

const batchCount = computed(() =>
  Math.max(1, Math.ceil(deckWords.value.length / batchSize.value))
)

// 当前组单词：words 的语义从「整库」变为「当前组」
const words = computed(() => {
  const start = currentBatchIndex.value * batchSize.value
  return deckWords.value.slice(start, start + batchSize.value)
})

// 当前词库是否有可用于填空/选择的例句
const hasExamples = computed(() => deckWords.value.some(word => word.example?.en))

const modeTips = {
  0: '读准音标，尝试联系',
  4: '遮蔽回忆，手动输入',
  3: '语境填空，选择答案'
}

const currentWord = computed(() => words.value[currentIndex.value] || {})
const currentGroup = computed(() => groups.value.find(g => g.id === currentGroupId.value))

// 快闪复习的词来源与模式
const flashReviewWords = computed(() => {
  if (flashScope.value === 'deck') return deckWords.value
  if (flashScope.value === 'favorites') return favorites.value
  return words.value
})
const flashCountdown = computed(() => flashScope.value === 'batch')
const flashTitle = computed(() => {
  if (flashScope.value === 'deck') return '⚡ 全词库快闪复习'
  if (flashScope.value === 'favorites') return '⚡ 记不住的词快闪'
  return '⚡ 5分钟快闪复习'
})
const isCurrentFavorite = computed(() =>
  favorites.value.some(w => w.word.toLowerCase() === (currentWord.value.word || '').toLowerCase())
)
const fileInput = ref(null)
const autoJumpDelay = ref(1)
const isFlashReview = ref(false)
const isSidebarOpen = ref(false)
const speechSupported = isSpeechSupported()
const view = ref('study')               // 'study' | 'settings'
const showStoryInStudy = ref(false)      // 主区是卡片还是故事流
const showWordDetail = ref(false)        // 主区是否显示单词详细页
const flashScope = ref('batch')          // 'batch' 当前组 | 'deck' 全词库 | 'favorites' 收藏夹
const showFavorites = ref(false)         // 主区是否显示收藏夹
const favorites = ref(loadFavorites())   // 全局「记不住的词库」
const autoSpeak = ref(loadAutoSpeak())
const flashAutoSpeak = ref(loadFlashAutoSpeak())
const flashBg = ref(loadFlashBg())
const statusMessage = ref('')
let statusTimer = null

watch(autoSpeak, (val) => saveAutoSpeak(val))
watch(flashAutoSpeak, (val) => saveFlashAutoSpeak(val))

// 组数或组大小变化时，防止下标越界
watch([batchSize, batchCount], () => {
  if (currentBatchIndex.value >= batchCount.value) {
    currentBatchIndex.value = batchCount.value - 1
  }
  if (currentIndex.value >= words.value.length) {
    currentIndex.value = Math.max(0, words.value.length - 1)
  }
})

// 只要当前单词出现就自动发音（进入页面、切组、上一个/下一个、答题跳转）
watch(currentWord, (word) => {
  if (autoSpeak.value && word.word) speak(word.word)
}, { immediate: true })

// 音标在线优先：查到就替换，失败时保留本地音标
const onlinePhonetic = ref('')
const phoneticLoading = ref(false)
let phoneticToken = 0
const displayPhonetic = computed(() => onlinePhonetic.value || currentWord.value.phonetic)

watch(currentWord, async (word) => {
  const token = ++phoneticToken
  onlinePhonetic.value = ''
  phoneticLoading.value = false
  if (word.word) {
    // 本地有音标时先显示本地，避免出现加载态
    phoneticLoading.value = !word.phonetic
    const info = await fetchWordInfo(word.word)
    if (token !== phoneticToken) return
    onlinePhonetic.value = pickPhonetic(info, loadSpeechAccent())
    phoneticLoading.value = false
  }
  // 预取下一词，切换时直接命中缓存
  const next = words.value[currentIndex.value + 1]
  if (next && next.word) fetchWordInfo(next.word)
}, { immediate: true })

const showStatus = (message) => {
  statusMessage.value = message
  clearTimeout(statusTimer)
  statusTimer = setTimeout(() => {
    statusMessage.value = ''
  }, 3000)
}

const pronounceCurrent = () => {
  if (!speak(currentWord.value.word)) {
    showStatus('当前设备无法播放发音，请检查网络或系统语音')
  }
}

const toggleSidebar = () => {
  isSidebarOpen.value = !isSidebarOpen.value
}

const loadGroups = () => {
  const sampleDeck = normalizeDeck(vocabulary, '示例词库').deck

  // 内置示例故事：种子版本升级时强制覆盖写入，让老用户也看到新版
  const SEED_KEY = 'reciteep:seed:sampleStory:v2'
  if (sampleDeck.story) {
    try {
      if (!localStorage.getItem(SEED_KEY)) {
        saveStory('sample', sampleDeck.story) // 覆盖旧版；删除过示例故事的也会重新获得
        localStorage.setItem(SEED_KEY, '1')
      }
    } catch {
      // localStorage 不可用时忽略，不影响示例词库本身
    }
  }

  const savedGroups = loadDecks().map(deck => ({
    id: deck.id,
    name: deck.name || '导入词库',
    data: { name: deck.name || '导入词库', words: deck.words }
  }))
  groups.value = [{ id: 'sample', name: sampleDeck.name, data: sampleDeck }, ...savedGroups]

  const lastId = loadLastDeckId()
  const targetId = groups.value.some(group => group.id === lastId) ? lastId : 'sample'
  selectGroup(targetId)
}

const selectGroup = (groupId) => {
  const group = groups.value.find(g => g.id === groupId)
  if (!group) return

  currentGroupId.value = groupId
  deckWords.value = group.data.words
  currentBatchIndex.value = 0
  currentIndex.value = 0
  showWordDetail.value = false

  // 没有例句的词库不能停留在填空类模式
  if (!hasExamples.value && (currentMode.value === 3 || currentMode.value === 4)) {
    currentMode.value = 0
  }
  saveLastDeckId(groupId)
}

// 切换到某一组
const selectBatch = (index) => {
  if (index < 0 || index >= batchCount.value) return
  currentBatchIndex.value = index
  currentIndex.value = 0
  showWordDetail.value = false
}

// 修改当前词库的每组单词数
const handleBatchSizeChange = (event) => {
  const raw = Number(event.target.value)
  const next = Number.isFinite(raw) && raw > 0
    ? Math.min(MAX_BATCH_SIZE, Math.floor(raw))
    : DEFAULT_BATCH_SIZE
  batchSizeMap.value = { ...batchSizeMap.value, [currentGroupId.value]: next }
  saveBatchSizes(batchSizeMap.value)
  currentBatchIndex.value = 0
  currentIndex.value = 0
  event.target.value = next
  showStatus(`每组 ${next} 个单词`)
}

// 鼠标拖拽滑动组号栏
let isDragging = false
let startX = 0
let scrollLeftStart = 0

const handleDragStart = (event) => {
  isDragging = true
  startX = event.pageX - event.currentTarget.offsetLeft
  scrollLeftStart = event.currentTarget.scrollLeft
  event.currentTarget.style.cursor = 'grabbing'
}

const handleDragMove = (event) => {
  if (!isDragging) return
  event.preventDefault()
  const x = event.pageX - event.currentTarget.offsetLeft
  const walk = (x - startX) * DRAG_SENSITIVITY
  event.currentTarget.scrollLeft = scrollLeftStart - walk
}

const handleDragEnd = (event) => {
  isDragging = false
  event.currentTarget.style.cursor = 'grab'
}

// 只持久化导入的词库，内置示例始终由代码提供
const persistGroups = () => {
  const decks = groups.value
    .filter(group => group.id !== 'sample')
    .map(group => ({ id: group.id, name: group.name, words: group.data.words }))
  return saveDecks(decks)
}

const deleteCurrentGroup = () => {
  const group = groups.value.find(g => g.id === currentGroupId.value)
  if (!group || group.id === 'sample') return
  if (!window.confirm(`确定删除词库「${group.name}」吗？`)) return

  groups.value = groups.value.filter(g => g.id !== group.id)

  // 同步清理该词库的组大小记录
  const nextBatchSizes = { ...batchSizeMap.value }
  delete nextBatchSizes[group.id]
  batchSizeMap.value = nextBatchSizes
  saveBatchSizes(nextBatchSizes)

  if (persistGroups()) {
    showStatus(`已删除词库「${group.name}」`)
  } else {
    showStatus('已删除，但浏览器存储更新失败')
  }
  selectGroup('sample')
}

const exportCurrentDeck = (format) => {
  const group = groups.value.find(g => g.id === currentGroupId.value)
  if (!group) {
    showStatus('当前没有可导出的词库')
    showExportMenu.value = false
    return
  }
  try {
    const deck = { id: group.id, name: group.name, words: group.data.words }
    const filename = format === 'xlsx'
      ? exportDeckXlsx(deck)
      : exportDeckJson(deck)
    const story = loadStory(group.id)
    const storyTip = story?.lines?.length ? ` + 故事 ${story.lines.length} 句` : ''
    showStatus(`已导出 ${filename}（${deck.words.length} 词${storyTip}）`)
  } catch (e) {
    console.error(e)
    showStatus('导出失败：' + (e.message || '未知错误'))
  }
  showExportMenu.value = false
}

const goNext = () => {
  if (currentIndex.value < words.value.length - 1) {
    currentIndex.value++
  }
}

const goPrev = () => {
  if (currentIndex.value > 0) {
    currentIndex.value--
  }
}

// 左右滑动切换单词
const SWIPE_MIN = 50
let swipeStartX = 0
let swipeStartY = 0
let swipeEligible = false

const handleSwipeStart = (event) => {
  if (event.touches.length !== 1) {
    swipeEligible = false
    return
  }
  // 组号栏/词库栏本身可横向滚动，输入控件也不参与滑动切词
  if (event.target.closest('.batch-chips, .group-selector, input, textarea, select')) {
    swipeEligible = false
    return
  }
  swipeStartX = event.touches[0].clientX
  swipeStartY = event.touches[0].clientY
  swipeEligible = words.value.length > 0
}

const handleSwipeEnd = (event) => {
  if (!swipeEligible) return
  swipeEligible = false
  const touch = event.changedTouches[0]
  if (!touch) return
  const dx = touch.clientX - swipeStartX
  const dy = touch.clientY - swipeStartY
  // 水平位移足够，且垂直位移不超过水平位移的 70%，避免与上下滚动冲突
  if (Math.abs(dx) < SWIPE_MIN || Math.abs(dy) > Math.abs(dx) * 0.7) return
  if (dx < 0) goNext()
  else goPrev()
}

const setMode = (mode) => {
  if ((mode === 3 || mode === 4) && !hasExamples.value) return
  currentMode.value = mode
}

const startFlashReview = (scope = 'batch') => {
  const list = scope === 'deck' ? deckWords.value : scope === 'favorites' ? favorites.value : words.value
  if (!list || list.length === 0) {
    showStatus(scope === 'favorites' ? '还没有收藏单词' : '当前没有可复习的单词')
    return
  }
  showWordDetail.value = false
  showFavorites.value = false
  flashScope.value = scope
  isFlashReview.value = true
}

// 切换收藏状态（记不住的词库）
const toggleFavorite = (word) => {
  if (!word || !word.word) return
  const key = word.word.toLowerCase()
  const exists = favorites.value.some(w => w.word.toLowerCase() === key)
  if (exists) {
    favorites.value = favorites.value.filter(w => w.word.toLowerCase() !== key)
    showStatus('已从记不住的词库移除')
  } else {
    favorites.value = [...favorites.value, { ...word, deckName: currentGroup.value?.name || '' }]
    showStatus('已加入记不住的词库')
  }
  saveFavorites(favorites.value)
}

const removeFavorite = (word) => {
  if (!word || !word.word) return
  const key = word.word.toLowerCase()
  favorites.value = favorites.value.filter(w => w.word.toLowerCase() !== key)
  saveFavorites(favorites.value)
}

// 打开收藏夹面板
const openFavorites = () => {
  showWordDetail.value = false
  showFavorites.value = true
}

// 打开故事集时收起详细页
const toggleStory = () => {
  showStoryInStudy.value = !showStoryInStudy.value
  if (showStoryInStudy.value) {
    showWordDetail.value = false
    showFavorites.value = false
  }
}

const exitFlashReview = () => {
  isFlashReview.value = false
}

// 只打乱当前组，写回整库对应位置
const shuffleWords = () => {
  const start = currentBatchIndex.value * batchSize.value
  const group = [...words.value]
  for (let i = group.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [group[i], group[j]] = [group[j], group[i]]
  }
  // 用新数组替换，避免改动词库原始数据（打乱仅在本次会话生效）
  const nextDeckWords = [...deckWords.value]
  nextDeckWords.splice(start, group.length, ...group)
  deckWords.value = nextDeckWords
  currentIndex.value = 0
  showStatus('已打乱当前组')
}

const handleAnswer = (isCorrect) => {
  if (currentIndex.value < words.value.length - 1) {
    goNext()
  }
}

const triggerFileInput = () => {
  fileInput.value?.click()
}

const handleFileSelect = async (event) => {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return

  let data, fallbackName, incomingStory
  try {
    const result = await parseFile(file)
    data = result.data
    fallbackName = result.name
    incomingStory = result.story || null
  } catch (err) {
    alert(err.message)
    return
  }

  const { deck, skipped, duplicates } = normalizeDeck(data, fallbackName)
  if (deck.words.length === 0) {
    alert('导入失败：没有找到有效单词')
    return
  }

  // JSON 顶层 story 优先，其次 xlsx 的 story sheet
  const storyPayload = deck.story?.lines?.length ? deck.story : incomingStory
  // 故事单独存 localStorage，不混进词库对象
  delete deck.story

  // 同名词库直接覆盖，避免重复堆叠
  const existing = groups.value.find(group => group.id !== 'sample' && group.name === deck.name)
  let targetId
  if (existing) {
    existing.data = deck
    targetId = existing.id
  } else {
    const newGroup = { id: 'imported-' + Date.now(), name: deck.name, data: deck }
    groups.value.push(newGroup)
    targetId = newGroup.id
  }

  const savedOk = persistGroups()

  // 带了故事就更新，没带则保留该词库原有故事
  if (storyPayload) {
    saveStory(targetId, storyPayload)
  }
  selectGroup(targetId)

  const details = []
  if (skipped) details.push(`跳过 ${skipped} 个无效`)
  if (duplicates) details.push(`去重 ${duplicates} 个`)
  if (storyPayload?.lines?.length) details.push(`含故事 ${storyPayload.lines.length} 句`)
  const summary = details.length ? `（${details.join('，')}）` : ''
  const storageTip = savedOk ? '' : '；保存到浏览器失败，刷新后会丢失'
  showStatus(`${existing ? '已更新' : '已导入'} ${deck.words.length} 个单词${summary}${storageTip}`)
}

onMounted(() => {
  loadGroups()
  preloadVoices()
})
</script>

<template>
  <!-- 顶部导航栏 -->
  <nav class="top-nav">
    <button class="menu-toggle" @click="toggleSidebar">☰</button>
    <div class="nav-title">ReciteEP</div>
    <div class="nav-tabs">
      <button :class="{ active: view === 'study' }" @click="view = 'study'; showStoryInStudy = false">📖 背单词</button>
      <button :class="{ active: view === 'settings' }" @click="view = 'settings'">⚙ 设置</button>
    </div>
  </nav>

  <!-- 背单词页 -->
  <div class="main-layout" v-if="view === 'study'" :style="{ '--sidebar-w': sidebarWidth + 'px' }">
    <div class="sidebar-overlay" :class="{ show: isSidebarOpen }" @click="toggleSidebar"></div>
    <div class="sidebar" :class="{ open: isSidebarOpen }">
      <h3>操作说明</h3>
      <div class="instruction-item active">
        <span class="mode-number">{{ currentMode }}</span>
        <span>{{ modeTips[currentMode] }}</span>
      </div>
      
      <h3>操作</h3>
      <div class="action-item">
        <button class="shuffle-btn" @click="shuffleWords" v-if="words.length > 1">
          🔀 打乱顺序
        </button>
      </div>
      <div class="action-item">
        <button class="flash-btn" @click="startFlashReview('batch')" v-if="words.length > 0">
          ⚡ 5分钟快闪复习
        </button>
      </div>
      <div class="action-item">
        <button class="flash-btn" @click="startFlashReview('deck')" v-if="deckWords.length > 0">
          📚 全词库快闪复习
        </button>
      </div>
      <div class="action-item">
        <button class="fav-panel-btn" :class="{ active: showFavorites }" @click="openFavorites">
          ⭐ 记不住的词库（{{ favorites.length }}）
        </button>
      </div>
      <div class="action-item">
        <button class="story-btn" :class="{ active: showStoryInStudy }" @click="toggleStory" v-if="deckWords.length > 0">
          📚 故事集
        </button>
      </div>
      <div class="action-item" v-if="currentGroupId !== 'sample'">
        <button class="delete-btn" @click="deleteCurrentGroup">🗑 删除当前词库</button>
      </div>
    </div>
    <!-- 侧栏宽度拖拽手柄（≥768px 显示） -->
    <div class="sidebar-resizer" @pointerdown.prevent="startResize" title="拖动调整侧栏宽度"></div>
    <!-- 外层全宽负责滚动（滚动条贴最右），内层 container 负责居中卡片 -->
    <div
      class="content-scroll"
      @touchstart.passive="handleSwipeStart"
      @touchend="handleSwipeEnd"
      @click="showExportMenu = false"
    >
      <div class="container">
      <!-- 词库切换栏：常驻，故事模式下也能切换词库 -->
      <div class="group-selector">
        <!-- 上排：词库，可横向滑动，多出隐藏 -->
        <div
          class="group-tabs"
          @mousedown="handleDragStart"
          @mousemove="handleDragMove"
          @mouseup="handleDragEnd"
          @mouseleave="handleDragEnd"
        >
          <div class="group-tabs-inner">
            <button
              v-for="group in groups"
              :key="group.id"
              :class="{ active: currentGroupId === group.id }"
              @click="selectGroup(group.id)"
            >
              {{ group.name }}
            </button>
          </div>
        </div>
        <!-- 下排：导入 / 导出 -->
        <div class="group-actions">
          <button class="import-btn" @click="triggerFileInput">导入文件</button>
          <div class="export-wrapper">
            <button class="export-btn" @click.stop="showExportMenu = !showExportMenu">导出 ▾</button>
            <div class="export-menu" v-if="showExportMenu" @click.stop>
              <button @click="exportCurrentDeck('json')">导出为 JSON</button>
              <button @click="exportCurrentDeck('xlsx')">导出为 Excel</button>
            </div>
          </div>
          <input type="file" ref="fileInput" accept=".json,.csv,.xlsx,.xls" style="display:none" @change="handleFileSelect" />
        </div>
      </div>

      <!-- 单词详细页：替代主区内容（保留词库切换栏） -->
      <WordDetailPage
        v-if="showWordDetail && words.length > 0 && !showStoryInStudy"
        :word="currentWord"
        :phonetic="displayPhonetic"
        :phonetic-loading="phoneticLoading"
        :mode="currentMode"
        :mode-tips="modeTips"
        :has-examples="hasExamples"
        :auto-jump-delay="autoJumpDelay"
        :counter="`第${currentBatchIndex + 1}组 · ${currentIndex + 1} / ${words.length}`"
        :has-prev="currentIndex > 0"
        :has-next="currentIndex < words.length - 1"
        @close="showWordDetail = false"
        @prev="goPrev"
        @next="goNext"
        @speak="pronounceCurrent"
        @answer="handleAnswer"
        @set-mode="setMode"
        @set-auto-jump-delay="autoJumpDelay = $event"
        :is-favorite="isCurrentFavorite"
        @toggle-favorite="toggleFavorite(currentWord)"
      />
      <!-- 收藏夹：覆盖主区 -->
      <FavoritesPanel
        v-else-if="showFavorites"
        :favorites="favorites"
        @close="showFavorites = false"
        @remove="removeFavorite"
        @launch-flash="startFlashReview('favorites')"
      />
      <!-- 故事模式：覆盖主区（但保留词库切换栏） -->
      <StoryPanel
        v-else-if="showStoryInStudy && deckWords.length > 0"
        :deck-id="currentGroupId"
        :deck-name="currentGroup?.name || ''"
        :deck-words="deckWords"
        @close="showStoryInStudy = false"
      />
      <template v-else>
      <!-- 组号栏：每组数量 + 切换组 -->
      <div class="batch-bar" v-if="words.length > 0">
        <div class="batch-size">
          <span>每组</span>
          <input
            class="batch-size-input"
            type="number"
            min="1"
            max="200"
            :value="batchSize"
            @change="handleBatchSizeChange"
          />
          <span>个</span>
        </div>
        <div
          class="batch-chips"
          @mousedown="handleDragStart"
          @mousemove="handleDragMove"
          @mouseup="handleDragEnd"
          @mouseleave="handleDragEnd"
        >
          <button
            v-for="n in batchCount"
            :key="n"
            :class="{ active: currentBatchIndex === n - 1 }"
            @click="selectBatch(n - 1)"
          >
            第{{ n }}组
          </button>
        </div>
      </div>

      <p class="import-status" v-if="statusMessage">{{ statusMessage }}</p>

      <!-- 手机端快捷操作行 -->
      <div class="quick-actions" v-if="words.length > 0">
        <button class="shuffle-btn" v-if="words.length > 1" @click="shuffleWords">🔀 打乱</button>
        <button class="flash-btn" @click="startFlashReview('batch')">⚡ 快闪</button>
        <button class="flash-btn" @click="startFlashReview('deck')">📚 全库快闪</button>
        <button class="fav-panel-btn" :class="{ active: showFavorites }" @click="openFavorites">⭐ 记不住（{{ favorites.length }}）</button>
        <button class="delete-btn" v-if="currentGroupId !== 'sample'" @click="deleteCurrentGroup">🗑 删除</button>
      </div>

      <div v-if="words.length === 0" class="empty-state">
        <div class="empty-icon">📚</div>
        <h2>暂无单词数据</h2>
        <p>请点击上方「导入文件」按钮导入单词数据</p>
        <p class="format-hint">支持 JSON / Excel (xlsx) / CSV，表格第一行是列名</p>
      </div>
      
      <template v-else>
        <div class="header">
          <div class="word-line">
            <h1 class="word-title clickable" title="点击查看详细页" @click="showWordDetail = true">{{ currentWord.word }}</h1>
            <button class="speak-btn" @click="pronounceCurrent" title="播放发音" aria-label="播放发音">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M11 5 6 9H3v6h3l5 4V5z" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                <path d="M18.5 5.5a9 9 0 0 1 0 13" />
              </svg>
            </button>
            <button
              class="fav-btn"
              :class="{ active: isCurrentFavorite }"
              @click="toggleFavorite(currentWord)"
              :title="isCurrentFavorite ? '取消收藏' : '加入记不住的词库'"
              :aria-label="isCurrentFavorite ? '取消收藏' : '加入记不住的词库'"
              v-if="currentWord.word"
            >{{ isCurrentFavorite ? '⭐' : '☆' }}</button>
          </div>
          <div class="counter">第{{ currentBatchIndex + 1 }}组 · {{ currentIndex + 1 }} / {{ words.length }}</div>
        </div>
        <p class="detail-hint">点击单词查看详细页</p>

        <!-- 主页面三要素：音标 / 核心义 / 线索（默认展开） -->
        <VocabCard
          v-if="displayPhonetic || phoneticLoading"
          label="音标"
          :content="displayPhonetic || '加载中…'"
          :default-visible="true"
          :mode-key="currentMode"
        />
        <VocabCard v-if="currentWord.core" label="核心义" :content="currentWord.core" :default-visible="true" :mode-key="currentMode" />
        <VocabCard v-if="currentWord.clue" label="线索" :content="currentWord.clue" :default-visible="true" :mode-key="currentMode" />

    <div class="mode-buttons">
      <button
        v-for="n in [0, 4, 3]"
        :key="n"
        :class="{ active: currentMode === n }"
        :title="n !== 0 && !hasExamples ? '当前词库没有例句' : modeTips[n]"
        :aria-label="n !== 0 && !hasExamples ? '当前词库没有例句' : modeTips[n]"
        :disabled="n !== 0 && !hasExamples"
        @click="setMode(n)"
      >
        {{ n }}
      </button>
    </div>
    <p class="mode-tip">{{ modeTips[currentMode] }}</p>
    
    <div class="auto-jump-setting" v-if="currentMode === 3">
      <span class="setting-label">自动跳转：</span>
      <select v-model="autoJumpDelay" class="delay-select">
        <option :value="0">关闭</option>
        <option :value="1">1秒</option>
        <option :value="2">2秒</option>
        <option :value="3">3秒</option>
        <option :value="5">5秒</option>
      </select>
    </div>

    <div class="nav-buttons">
      <button @click="goPrev" :disabled="currentIndex === 0">上一个</button>
      <button @click="goNext" :disabled="currentIndex === words.length - 1">下一个</button>
    </div>
      </template>   <!-- 内层 template v-else：卡片/例句 -->
      </template>   <!-- 外层 template v-else：故事模式的 else，正常卡片模式 -->
      </div>   <!-- close .container -->
    </div>     <!-- close .content-scroll -->
  </div>       <!-- close .main-layout -->

  <!-- 设置页 -->
  <SettingsPage
    v-else
    :speech-supported="speechSupported"
    @update:flash-bg="flashBg = $event"
  />

  <!-- 快闪复习弹层（在两页之外） -->
  <FlashReview
    v-if="isFlashReview"
    :words="flashReviewWords"
    :flash-auto-speak="flashAutoSpeak"
    :flash-bg="flashBg"
    :countdown="flashCountdown"
    :title="flashTitle"
    :favorites="favorites"
    @toggle-favorite="toggleFavorite"
    @exit="exitFlashReview"
  />
</template>

<style scoped>
.main-layout {
  display: flex;
  /* 视口锁定：学习页整体不滚动，仅内容区局部滚动 */
  height: calc(100vh - 56px);
  height: calc(100dvh - 56px);
  min-height: 0;
  position: relative;

  /* 尺寸变量：按视口高度分档覆盖（见文件末尾），保证一屏看全 */
  --container-pad: 20px;
  --word-size: 32px;
  --card-pad-y: 14px;
  --card-pad-x: 18px;
  --card-gap: 8px;
  --label-size: 12px;
  --text-size: 15px;
  --text-lh: 1.45;
  --block-gap: 10px;
  --mode-btn: 40px;
  --nav-btn-pad: 12px;
}

.sidebar {
  width: var(--sidebar-w, 260px);
  padding: 20px 16px;
  background: var(--surface-2);
  border-right: 1px solid var(--border);
  flex-shrink: 0;
  overflow-y: auto;
}

/* 侧栏宽度拖拽手柄 */
.sidebar-resizer {
  flex: 0 0 6px;
  position: relative;
  cursor: col-resize;
  touch-action: none;
}

.sidebar-resizer::after {
  content: '';
  position: absolute;
  left: 2px;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--border);
  transition: background 0.15s ease;
}

.sidebar-resizer:hover::after,
.sidebar-resizer:active::after {
  background: var(--brand);
}

:global(body.col-resizing),
:global(body.col-resizing *) {
  cursor: col-resize !important;
  user-select: none !important;
}

.menu-toggle {
  display: none;
  width: 40px;
  height: 40px;
  padding: 0;
  border: none;
  border-radius: var(--r-md);
  background: var(--surface-2);
  font-size: 20px;
  cursor: pointer;
  touch-action: manipulation;
  flex-shrink: 0;
}

.sidebar-overlay {
  display: none;
}

@media (max-width: 767px) {
  .menu-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  /* 手机抽屉不支持拖拽调宽 */
  .sidebar-resizer {
    display: none;
  }

  .sidebar {
    position: fixed;
    left: -280px;
    top: 0;
    bottom: 0;
    width: 260px;
    z-index: 101;
    padding: 70px 20px 40px;
    transition: left 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    box-shadow: 2px 0 20px rgba(0, 0, 0, 0.15);
    overflow-y: auto;
  }

  .sidebar.open {
    left: 0;
  }

  .sidebar-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 100;
    display: none;
  }

  .sidebar-overlay.show {
    display: block;
  }

  .container {
    max-width: 100%;
  }

  .speak-btn {
    width: 32px;
    height: 32px;
  }

  /* 计数器不再绝对定位，避免与单词/发音按钮重叠 */
  .counter {
    position: static;
    text-align: center;
    margin-top: 4px;
    font-size: 13px;
  }

  .group-selector {
    gap: 6px;
  }

  .group-selector button {
    padding: 8px 14px;
    font-size: 13px;
    min-width: 70px;
  }

  .batch-chips {
    padding: 2px 0;
  }

  .batch-chips button {
    padding: 6px 12px;
    font-size: 12px;
  }

  .nav-buttons {
    gap: 12px;
  }

  .empty-state {
    padding: 40px 16px;
  }

  .empty-icon {
    font-size: 56px;
  }

  .empty-state h2 {
    font-size: 20px;
  }

  .empty-state p {
    font-size: 14px;
  }
}

.sidebar h3 {
  color: var(--text);
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
}

.instruction-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 10px;
  margin: 4px 0;
  color: var(--text-2);
  font-size: 13px;
  border-radius: var(--r-md);
  transition: all 0.2s ease;
}

.instruction-item.active {
  background: var(--brand-grad);
  color: #fff;
  box-shadow: var(--shadow-md);
}

.shuffle-btn {
  width: 100%;
  padding: 12px;
  background: var(--brand-grad);
  color: white;
  border: none;
  border-radius: var(--r-md);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.shuffle-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(99, 102, 241, 0.4);
}

.flash-btn {
  width: 100%;
  padding: 12px;
  background: var(--flash-grad);
  color: white;
  border: none;
  border-radius: var(--r-md);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.flash-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(236, 72, 153, 0.4);
}

.story-btn {
  width: 100%;
  padding: 12px;
  background: var(--story-grad);
  color: white;
  border: none;
  border-radius: var(--r-md);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.story-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(245, 158, 11, 0.4);
}

.story-btn.active {
  background: linear-gradient(135deg, #dc2626 0%, #b91c1c 100%);
  box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.2);
}

.delete-btn {
  width: 100%;
  padding: 12px;
  background: var(--surface);
  color: var(--danger);
  border: 1px solid #fecaca;
  border-radius: var(--r-md);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.delete-btn:hover {
  background: #fef2f2;
}

.shuffle-btn:active {
  transform: translateY(0);
}

.instruction-item.active .mode-number {
  background: #fff;
  color: var(--brand);
}

.mode-number {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  background: var(--brand);
  color: #fff;
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 600;
}

/* 外层全宽滚动区：滚动条贴视口最右，页面整体不滚 */
.content-scroll {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  min-height: 0;
  overscroll-behavior: contain;
}

/* 内层：仅负责居中卡片，不再滚动 */
.container {
  max-width: 500px;
  margin: 0 auto;
  padding: var(--container-pad);
  position: relative;
}

.group-selector {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin-bottom: var(--block-gap);
}

/* 上排：词库横向滑动区，多出隐藏不换行 */
.group-tabs {
  width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 2px 0;
  cursor: grab;
  user-select: none;
  scrollbar-width: none;
}

.group-tabs::-webkit-scrollbar {
  display: none;
}

/* 内层 max-content + auto 左右边距：少时居中，多时溢出可滑且左端不被剪裁 */
.group-tabs-inner {
  display: flex;
  gap: 8px;
  width: max-content;
  margin: 0 auto;
}

.group-tabs button {
  flex-shrink: 0;
  white-space: nowrap;
}

/* 下排：导入 / 导出 */
.group-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: center;
}

.group-selector button {
  padding: 8px 16px;
  border: 1.5px solid var(--border);
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--text-2);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.group-selector button.active {
  background: var(--brand-grad);
  border-color: transparent;
  color: #fff;
  box-shadow: var(--shadow-md);
}

.group-selector button:hover {
  border-color: var(--brand);
}

.group-selector .import-btn {
  background: var(--success);
  border-color: var(--success);
  color: #fff;
}

.group-selector .import-btn:hover {
  background: #059669;
  border-color: #059669;
}

.group-selector .export-wrapper {
  position: relative;
  display: inline-block;
}

.group-selector .export-btn {
  background: var(--info);
  border-color: var(--info);
  color: #fff;
}

.group-selector .export-btn:hover {
  background: #2563eb;
  border-color: #2563eb;
}

.group-selector .export-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  min-width: 140px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  box-shadow: var(--shadow-lg);
  padding: 4px 0;
  z-index: 50;
}

.group-selector .export-menu button {
  display: block;
  width: 100%;
  padding: 8px 14px;
  border: none;
  background: transparent;
  text-align: left;
  border-radius: 0;
  color: var(--text);
  font-size: 13px;
  cursor: pointer;
}

.group-selector .export-menu button:hover {
  background: var(--brand-soft);
  border-color: transparent;
}

/* 组号栏：上下两行，上为每组数量，下为组号滚动条 */
.batch-bar {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  margin-bottom: var(--block-gap);
}

.batch-size {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  color: var(--text-2);
  flex-shrink: 0;
}

.batch-size-input {
  width: 56px;
  padding: 6px 4px;
  text-align: center;
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  font-size: 13px;
  color: var(--text);
  outline: none;
}

.batch-size-input:focus {
  border-color: var(--brand);
}

.batch-chips {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  overflow-y: hidden;
  flex-wrap: nowrap;
  max-width: 100%;
  padding: 2px 0;
  scrollbar-width: none;
  cursor: grab;
  user-select: none;
}

.batch-chips::-webkit-scrollbar {
  display: none;
}

.batch-chips button {
  flex-shrink: 0;
  padding: 6px 14px;
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  background: var(--surface);
  color: var(--text-2);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s ease;
  white-space: nowrap;
}

.batch-chips button:hover {
  border-color: var(--brand);
}

.batch-chips button.active {
  background: var(--brand);
  border-color: var(--brand);
  color: #fff;
}

.import-status {
  text-align: center;
  color: var(--success);
  font-size: 13px;
  margin: -4px 0 var(--block-gap);
}

/* 手机端快捷操作行：基础隐藏，窄屏显示（显示规则在样式末尾，见 .quick-actions 媒体查询） */
.quick-actions {
  display: none;
  gap: 8px;
  margin-bottom: 0;
  flex-wrap: wrap;
}

.quick-actions button {
  flex: 1 1 calc(50% - 8px);
  width: auto;
  padding: 10px 8px;
  font-size: 13px;
}

.header {
  margin-bottom: var(--block-gap);
  position: relative;
}

.word-title {
  text-align: center;
  font-size: var(--word-size);
  color: var(--text);
  font-weight: 700;
  margin: 0;
}

/* 点击单词进入详细页 */
.word-title.clickable {
  cursor: pointer;
  transition: color 0.2s ease;
}

.word-title.clickable:hover {
  color: var(--brand);
}

.detail-hint {
  text-align: center;
  color: var(--text-3);
  font-size: 12px;
  margin: calc(var(--block-gap) * -0.4) 0 var(--block-gap);
}

.counter {
  position: absolute;
  top: 0;
  right: 0;
  color: var(--text-3);
  font-size: 14px;
  white-space: nowrap;
}

/* 顶部导航栏 */
.top-nav {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 56px;
  padding: 0 16px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  position: sticky;
  top: 0;
  z-index: 50;
}

.nav-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--text);
}

.nav-tabs {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

.nav-tabs button {
  padding: 8px 16px;
  border: 1.5px solid transparent;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text-2);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.nav-tabs button:hover {
  border-color: var(--border);
}

.nav-tabs button.active {
  background: var(--brand-grad);
  border-color: transparent;
  color: #fff;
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

.auto-jump-setting .delay-select {
  padding: 8px 12px;
  border: 1.5px solid var(--border);
  border-radius: var(--r-md);
  background: var(--surface);
  font-size: 14px;
  cursor: pointer;
  outline: none;
}

.auto-jump-setting .delay-select:focus {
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

.empty-state {
  text-align: center;
  padding: 60px 20px;
}

.empty-icon {
  font-size: 64px;
  margin-bottom: 20px;
}

.empty-state h2 {
  color: var(--text);
  font-size: 24px;
  margin-bottom: 12px;
}

.empty-state p {
  color: var(--text-2);
  font-size: 14px;
  margin-bottom: 8px;
}

.empty-state .format-hint {
  font-size: 12px;
  color: var(--text-3);
  background: var(--surface-2);
  padding: 8px 16px;
  border-radius: var(--r-md);
  display: inline-block;
}

.word-line {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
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

/* 主页面收藏按钮 */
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
  transition: background 0.2s ease, color 0.2s ease, transform 0.1s ease;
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

/* 侧栏「记不住的词库」按钮 */
.fav-panel-btn {
  width: 100%;
  padding: 12px;
  background: var(--surface);
  border: 1.5px solid var(--border);
  border-radius: var(--r-md);
  color: var(--text-2);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.fav-panel-btn:hover {
  border-color: #f59e0b;
  color: #f59e0b;
}

.fav-panel-btn.active {
  border-color: #f59e0b;
  background: rgba(245, 158, 11, 0.1);
  color: #b45309;
}

/* 900px 左右高度（常见笔记本）：两行词库栏后略压缩卡片，尽量一屏看全 */
@media (max-height: 900px) {
  .main-layout {
    --card-pad-y: 10px;
    --card-gap: 6px;
  }
}

/* 按视口高度分档压缩尺寸，保证一屏看全（写在最后以覆盖前面默认值） */
@media (max-height: 860px) {
  .main-layout {
    --container-pad: 14px;
    --word-size: 28px;
    --card-pad-y: 10px;
    --card-pad-x: 16px;
    --card-gap: 5px;
    --label-size: 10px;
    --text-size: 14px;
    --text-lh: 1.35;
    --block-gap: 7px;
    --mode-btn: 36px;
    --nav-btn-pad: 10px;
  }
}

@media (max-height: 720px) {
  .main-layout {
    --container-pad: 12px;
    --word-size: 24px;
    --card-pad-y: 8px;
    --card-pad-x: 14px;
    --card-gap: 5px;
    --label-size: 10px;
    --text-size: 13px;
    --text-lh: 1.35;
    --block-gap: 6px;
    --mode-btn: 32px;
    --nav-btn-pad: 8px;
  }
}

@media (max-height: 640px) {
  .main-layout {
    --container-pad: 8px;
    --word-size: 20px;
    --card-pad-y: 3px;
    --card-pad-x: 12px;
    --card-gap: 3px;
    --label-size: 9px;
    --text-size: 12px;
    --text-lh: 1.3;
    --block-gap: 3px;
    --mode-btn: 28px;
    --nav-btn-pad: 4px;
  }

  /* 极矮屏隐藏模式提示（侧栏「操作说明」已显示同样内容） */
  .mode-tip {
    display: none;
  }
}

/* 手机窄屏：快捷操作行显示（放在最后以覆盖基础的 display:none） */
@media (max-width: 767px) {
  .quick-actions {
    display: flex;
    margin-bottom: var(--block-gap);
  }

  /* 词库栏：两行布局在手机端收紧，尽量一屏放下（基础规则的 column 布局仍生效） */
  .group-selector {
    gap: 4px;
    margin-bottom: 3px;
  }
  .group-tabs-inner,
  .group-actions {
    gap: 5px;
  }
  .group-selector button {
    padding: 5px 12px;
    font-size: 12px;
    min-width: 58px;
  }
}
</style>
