<script setup>
import { ref, computed, watch } from 'vue'

const props = defineProps({
  label: {
    type: String,
    required: true
  },
  content: {
    type: String,
    default: ''
  },
  example: {
    type: Object,
    default: null
  },
  defaultVisible: {
    type: Boolean,
    default: true
  },
  modeKey: {
    type: Number,
    default: 0
  },
  clozeWord: {
    type: String,
    default: ''
  },
  isClozeMode: {
    type: Boolean,
    default: false
  },
  isQuizMode: {
    type: Boolean,
    default: false
  },
  autoJumpDelay: {
    type: Number,
    default: 1
  }
})

const isEnVisible = ref(true)
const isCnVisible = ref(true)
const isContentVisible = ref(props.defaultVisible)
const isClozeRevealed = ref(false)
const userInput = ref('')
const selectedAnswer = ref('')
const localDelay = ref(props.autoJumpDelay)
const isCorrect = ref(false)
const showResult = ref(false)

const emit = defineEmits(['answer'])

const clozeSentence = computed(() => {
  if (!props.example || !props.example.en || !props.isClozeMode && !props.isQuizMode) {
    return props.example?.en || ''
  }
  const wordToCloze = props.example.cloze || props.clozeWord
  if (!wordToCloze) {
    return props.example.en
  }
  const regex = new RegExp(`\\b${wordToCloze}\\b`, 'gi')
  return props.example.en.replace(regex, '________')
})

const clozeWordDisplay = computed(() => {
  return props.example?.cloze || props.clozeWord || ''
})

const quizOptions = ref([])

const shuffleOptions = () => {
  if (!props.isQuizMode || !props.example) {
    quizOptions.value = []
    return
  }
  const correctAnswer = props.example.cloze || props.clozeWord
  const distractors = props.example.distractors || []
  const allOptions = [correctAnswer, ...distractors]
  quizOptions.value = allOptions.sort(() => Math.random() - 0.5)
}

const selectAnswer = (answer) => {
  if (showResult.value) return
  selectedAnswer.value = answer
  isCorrect.value = answer === (props.example.cloze || props.clozeWord)
  showResult.value = true
  if (localDelay.value > 0) {
    setTimeout(() => {
      emit('answer', isCorrect.value)
    }, localDelay.value * 1000)
  }
}

watch(() => props.modeKey, () => {
  isEnVisible.value = true
  isCnVisible.value = true
  isContentVisible.value = props.defaultVisible
  isClozeRevealed.value = false
  userInput.value = ''
  selectedAnswer.value = ''
  isCorrect.value = false
  showResult.value = false
})

watch(() => props.defaultVisible, (newVal) => {
  isContentVisible.value = newVal
})

watch(() => props.autoJumpDelay, (newVal) => {
  if (!showResult.value) {
    localDelay.value = newVal
  }
})

watch(() => props.isClozeMode, (newVal) => {
  if (newVal) {
    isClozeRevealed.value = false
    userInput.value = ''
  }
})

watch(() => props.isQuizMode, (newVal) => {
  if (newVal) {
    shuffleOptions()
  }
})

watch(() => props.example, () => {
  selectedAnswer.value = ''
  isCorrect.value = false
  showResult.value = false
  isClozeRevealed.value = false
  userInput.value = ''
  shuffleOptions()
}, { deep: true })

const toggleEn = () => {
  isEnVisible.value = !isEnVisible.value
}

const toggleCn = () => {
  isCnVisible.value = !isCnVisible.value
}

const toggleContent = () => {
  isContentVisible.value = !isContentVisible.value
}

const toggleCloze = () => {
  isClozeRevealed.value = !isClozeRevealed.value
}

const resetQuiz = () => {
  selectedAnswer.value = ''
  isCorrect.value = false
  showResult.value = false
  shuffleOptions()
}
</script>

<template>
  <div class="vocab-card" :class="{ clickable: !example }" @click="example ? null : toggleContent()">
    <div class="card-label">{{ label }}</div>
    <div class="card-content" v-if="example">
      <div v-if="isQuizMode" class="quiz-container">
        <p class="example-en cloze">{{ clozeSentence }}</p>
        <div class="example-item" @click="toggleCn">
          <span class="hint" v-if="!isCnVisible">点击显示中文</span>
          <p class="example-cn" v-else>{{ example.cn }}</p>
        </div>
        <div class="quiz-options">
          <button
            v-for="option in quizOptions"
            :key="option"
            :class="{ 
              'quiz-option': true,
              'selected': selectedAnswer === option,
              'correct': showResult && option === (example.cloze || clozeWord),
              'wrong': showResult && selectedAnswer === option && !isCorrect
            }"
            @click="selectAnswer(option)"
            :disabled="showResult"
          >
            {{ option }}
          </button>
        </div>
        <div class="quiz-result" v-if="showResult">
          <span class="result-icon" :class="{ 'correct': isCorrect, 'wrong': !isCorrect }">
            {{ isCorrect ? '✅' : '❌' }}
          </span>
          <span class="result-text">{{ isCorrect ? '正确答案！' : `正确答案：${example.cloze || clozeWord}` }}</span>
        </div>
        <div class="quiz-actions" v-if="showResult">
          <button class="retry-btn" @click.stop="resetQuiz">🔁 再练一次</button>
        </div>
      </div>
      <div v-else-if="isClozeMode" class="cloze-container">
        <div class="cloze-item" @click="toggleCloze">
          <span class="hint" v-if="!isClozeRevealed">点击显示答案</span>
          <p class="example-en" v-else>{{ example.en }}</p>
          <p class="example-en cloze" v-if="!isClozeRevealed">{{ clozeSentence }}</p>
        </div>
        <div class="input-container">
          <input 
            v-model="userInput" 
            type="text" 
            class="user-input" 
            placeholder="输入答案..."
            autocomplete="off"
          />
        </div>
        <div class="example-item" @click="toggleCn">
          <span class="hint" v-if="!isCnVisible">点击显示中文</span>
          <p class="example-cn" v-else>{{ example.cn }}</p>
        </div>
      </div>
      <div v-else>
        <div class="example-item" @click="toggleEn">
          <span class="hint" v-if="!isEnVisible">点击显示英文</span>
          <p class="example-en" v-else>{{ example.en }}</p>
        </div>
        <div class="example-item" @click="toggleCn">
          <span class="hint" v-if="!isCnVisible">点击显示中文</span>
          <p class="example-cn" v-else>{{ example.cn }}</p>
        </div>
      </div>
    </div>
    <div class="card-content" v-else>
      <span class="hint" v-if="!isContentVisible">点击显示</span>
      <template v-else>{{ content }}</template>
    </div>
  </div>
</template>

<style scoped>
.vocab-card {
  background: var(--surface);
  border-radius: var(--r-lg);
  padding: var(--card-pad-y, 14px) var(--card-pad-x, 18px);
  margin-bottom: var(--card-gap, 8px);
  box-shadow: var(--shadow-sm);
  border: 1px solid var(--border);
}

.vocab-card.clickable {
  cursor: pointer;
  transition: all 0.3s ease;
}

.vocab-card.clickable:hover {
  box-shadow: var(--shadow-md);
  transform: translateY(-2px);
}

.card-label {
  font-size: var(--label-size, 12px);
  color: var(--text-3);
  margin-bottom: 3px;
  font-weight: 500;
}

.card-content {
  color: var(--text);
  font-size: var(--text-size, 15px);
  line-height: var(--text-lh, 1.45);
}

.example-item {
  cursor: pointer;
  padding: 2px 0;
  border-radius: var(--r-sm);
  transition: all 0.2s ease;
}

.example-item:hover {
  background: var(--surface-2);
}

.example-en {
  color: var(--text);
  margin-bottom: 2px;
}

.example-cn {
  color: var(--text-2);
  font-size: calc(var(--text-size, 15px) * 0.92);
}

.hint {
  color: var(--text-3);
  font-size: 14px;
  font-style: italic;
}

.cloze-container {
  padding: 8px 0;
}

.cloze-item {
  cursor: pointer;
  padding: 4px 0;
  border-radius: var(--r-sm);
  transition: all 0.2s ease;
}

.cloze-item:hover {
  background: var(--surface-2);
}

.example-en.cloze {
  color: var(--text);
  margin-bottom: 12px;
  font-weight: 500;
}

.input-container {
  margin: 12px 0;
}

.user-input {
  width: 100%;
  padding: 10px 14px;
  border: 1.5px solid var(--border);
  border-radius: var(--r-md);
  font-size: 16px;
  font-family: inherit;
  background: var(--surface-2);
  transition: all 0.2s ease;
  box-sizing: border-box;
}

.user-input:focus {
  outline: none;
  border-color: var(--brand);
  background: var(--surface);
  box-shadow: 0 0 0 3px var(--brand-soft);
}

.user-input::placeholder {
  color: var(--text-3);
}

.quiz-container {
  padding: 8px 0;
}

.quiz-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 12px 0;
}

.quiz-option {
  padding: 12px 16px;
  border: 1.5px solid var(--border);
  border-radius: var(--r-md);
  background: var(--surface);
  font-size: 16px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
  text-align: left;
  color: var(--text);
}

.quiz-option:hover:not(:disabled) {
  border-color: var(--brand);
  background: var(--brand-soft);
}

.quiz-option.selected {
  border-color: var(--brand);
  background: var(--brand-soft);
  color: var(--brand);
}

.quiz-option.correct {
  border-color: var(--success);
  background: #d1fae5;
  color: #065f46;
}

.quiz-option.wrong {
  border-color: var(--danger);
  background: #fee2e2;
  color: #991b1b;
}

.quiz-option:disabled {
  cursor: default;
}

.quiz-result {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  border-radius: var(--r-md);
  margin-top: 12px;
  background: var(--surface-2);
}

.result-icon {
  font-size: 20px;
}

.result-text {
  font-weight: 500;
  color: var(--text);
}

.quiz-actions {
  margin-top: 12px;
}

.retry-btn {
  padding: 10px 20px;
  border: 1.5px solid var(--brand);
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--brand);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
}

.retry-btn:hover {
  background: var(--brand);
  color: #fff;
}
</style>
