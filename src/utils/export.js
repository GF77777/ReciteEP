// 词库导出：JSON / XLSX

import * as XLSX from 'xlsx'
import { loadStory } from './storage'

// 清洗 Windows 非法文件名字符
const sanitizeFilename = (name) =>
  String(name || '词库').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) || '词库'

// 触发浏览器下载
const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  // 下一帧释放，避免某些浏览器提前释放导致下载为空
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * 导出 JSON（完整保留嵌套结构）
 * @param {object} deck { id?, name, words }
 */
export const exportDeckJson = (deck) => {
  const filename = `${sanitizeFilename(deck?.name || '词库')}.json`
  // 从 localStorage 读取当前词库的故事，有就带上
  const story = deck?.id ? loadStory(deck.id) : null
  const output = { name: deck.name, words: deck.words }
  if (story && story.lines?.length > 0) {
    output.story = { style: story.style || '', lines: story.lines }
  }
  const blob = new Blob([JSON.stringify(output, null, 2)], {
    type: 'application/json;charset=utf-8'
  })
  downloadBlob(blob, filename)
  return filename
}

// 导出 XLSX：words sheet（单词表）+ story sheet（故事，有才写）
export const exportDeckXlsx = (deck) => {
  const rows = (deck?.words || []).map((w) => ({
    word: w.word || '',
    phonetic: w.phonetic || '',
    core: w.core || '',
    usage: w.usage || '',
    clue: w.clue || '',
    example_en: w.example?.en || '',
    example_cn: w.example?.cn || '',
    cloze: w.example?.cloze || w.word || '',
    distractors: (w.example?.distractors || []).join(', ')
  }))
  const ws = XLSX.utils.json_to_sheet(rows)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'words')

  // 故事 sheet：style 只在第一行写，其余行留空
  const story = deck?.id ? loadStory(deck.id) : null
  if (story && story.lines?.length > 0) {
    const storyRows = story.lines.map((line, i) => ({
      index: i + 1,
      style: i === 0 ? (story.style || '') : '',
      sentence: line.sentence || '',
      word: line.word || '',
      pos: line.pos || '',
      meaning: line.meaning || ''
    }))
    const storyWs = XLSX.utils.json_to_sheet(storyRows)
    XLSX.utils.book_append_sheet(wb, storyWs, 'story')
  }

  const filename = `${sanitizeFilename(deck?.name || '词库')}.xlsx`
  XLSX.writeFile(wb, filename)
  return filename
}
