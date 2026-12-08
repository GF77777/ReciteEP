<script setup>
// 记不住的词库：全局收藏夹面板
defineProps({
  favorites: { type: Array, default: () => [] }
})
const emit = defineEmits(['close', 'remove', 'launch-flash'])
</script>

<template>
  <div class="favorites-panel">
    <!-- 顶部栏 -->
    <div class="fav-header">
      <div class="fav-title-row">
        <span class="fav-icon">⭐</span>
        <span class="fav-title">记不住的词库（{{ favorites.length }}）</span>
      </div>
      <div class="fav-actions">
        <button v-if="favorites.length > 0" class="btn-flash" @click="emit('launch-flash')">⚡ 快闪复习</button>
        <button class="btn-close" @click="emit('close')" title="关闭" aria-label="关闭">关闭</button>
      </div>
    </div>

    <!-- 空态 -->
    <div v-if="favorites.length === 0" class="fav-empty">
      <div class="empty-icon">⭐</div>
      <h2>还没有收藏单词</h2>
      <p>在单词旁点击 ⭐ 即可加入「记不住的词库」</p>
    </div>

    <!-- 收藏列表 -->
    <div v-else class="fav-list">
      <div class="fav-item" v-for="w in favorites" :key="w.word">
        <div class="fav-main">
          <span class="fav-word">{{ w.word }}</span>
          <span class="fav-phonetic" v-if="w.phonetic">{{ w.phonetic }}</span>
          <span class="fav-deck" v-if="w.deckName">· {{ w.deckName }}</span>
        </div>
        <span class="fav-core" v-if="w.core">{{ w.core }}</span>
        <button class="btn-remove" @click="emit('remove', w)" title="移除" aria-label="移除">✕</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.favorites-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding: 16px;
  overflow-y: auto;
  max-width: 600px;
  margin: 0 auto;
}

.fav-header {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  background: var(--surface-2);
  border-radius: var(--r-md);
  margin-bottom: 14px;
  flex-shrink: 0;
}

.fav-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.fav-icon {
  font-size: 18px;
}

.fav-title {
  font-size: 17px;
  font-weight: 700;
  color: var(--text);
}

.fav-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.fav-actions button {
  padding: 8px 16px;
  border: none;
  border-radius: var(--r-md);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.btn-flash {
  background: var(--flash-grad, linear-gradient(135deg, #f59e0b, #ef4444));
  color: #fff;
  font-weight: 600;
}

.btn-flash:hover {
  transform: translateY(-1px);
  box-shadow: var(--shadow-sm);
}

.btn-close {
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--text-2);
}

.btn-close:hover {
  border-color: var(--brand);
  color: var(--brand);
}

/* 空态 */
.fav-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 40px 20px;
  color: var(--text-3);
}

.fav-empty .empty-icon {
  font-size: 48px;
  margin-bottom: 12px;
}

.fav-empty h2 {
  margin: 0 0 8px;
  font-size: 18px;
  color: var(--text-2);
}

.fav-empty p {
  margin: 0;
  font-size: 14px;
}

/* 列表 */
.fav-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.fav-item {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-md);
  padding: 12px 14px;
}

.fav-main {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}

.fav-word {
  font-size: 17px;
  font-weight: 600;
  color: var(--text);
}

.fav-phonetic {
  font-size: 13px;
  color: var(--text-3);
}

.fav-deck {
  font-size: 12px;
  color: var(--text-3);
}

.fav-core {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  color: var(--text-2);
  text-align: left;
}

.btn-remove {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--text-3);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.btn-remove:hover {
  background: var(--danger);
  color: #fff;
}

@media (max-width: 420px) {
  .fav-item {
    flex-wrap: wrap;
  }

  .fav-core {
    width: 100%;
  }
}
</style>
