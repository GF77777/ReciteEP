// 语境故事：提示词生成器 + AI 返回文本解析器

// 完整提示词模板（原样来自用户需求）
const SYSTEM_PROMPT = `角色：你是一名英语老师，擅长把单词编进超短中文小故事里帮助记忆。
任务：我给你一组单词，请把它们编成一个连贯的小故事，要求如下：
一句嵌一个单词，按我给出的单词顺序，逐句出现，不遗漏、不重复。
以中文为主，把英文单词自然嵌进中文句子里。
每个单词后面用括号标注「词性 + 极简释义」，例：egg（n.鸡蛋）。词性缩写用 n./v./adj./adv. 等，释义尽量压到 1 个词。
句子砍到最短，只留主干，做到"一词一动作"，能省则省（可用「她」「即」等文言短词），但整段读下来仍是一条完整故事线（有人物、有发展、有结果）。
故事要贴合单词本身的含义，让语境帮助理解词义。
输出格式：先一行说明风格，再逐句排列，每句独占一行，单词加粗。`

/**
 * 构建发给 AI 的完整提示词
 * @param {string} deckName 词库名
 * @param {Array<{word:string}>} words 单词数组
 * @returns {string} 完整提示词文本
 */
export function buildStoryPrompt(deckName, words) {
  if (!words || words.length === 0) {
    return SYSTEM_PROMPT + `\n\n（当前词库为空，请先导入单词）`
  }
  const wordList = words.map(w => w.word).join('、')
  return `${SYSTEM_PROMPT}\n\n词库「${deckName || '未命名'}」的 ${words.length} 个单词：\n${wordList}`
}

/**
 * 解析 AI 返回的故事文本
 * @param {string} text AI 返回的全文
 * @returns {{style: string, lines: Array<{word, sentence, pos, meaning}>}}
 */
export function parseStoryText(text) {
  if (!text || !text.trim()) {
    return { style: '', lines: [] }
  }

  const rawLines = text.trim().split(/\r?\n/).filter(l => l.trim())

  // 提取风格行（第一行包含"风格/Style"等字样）
  let style = ''
  const contentLines = []
  const STYLE_RE = /^(风格|样式|style)\s*[：:]\s*/i
  for (const line of rawLines) {
    if (!style && STYLE_RE.test(line.trim())) {
      style = line.trim().replace(STYLE_RE, '')
    } else {
      contentLines.push(line.trim())
    }
  }

  // 逐行解析
  const lines = contentLines.map(sentence => {
    // 1) 先找 markdown 加粗的单词：**word**
    let word = ''
    const boldMatch = sentence.match(/\*\*([^*]+)\*\*/)
    if (boldMatch) {
      word = boldMatch[1].trim()
    } else {
      // 容错：找句子里第一个连续英文单词串（≥2 字母）
      const engMatch = sentence.match(/[A-Za-z][A-Za-z\-']+/)
      word = engMatch ? engMatch[0] : ''
    }

    // 2) 提取括号里的词性+释义，兼容中英文括号
    const parenMatch = sentence.match(/[（(]\s*([^)）]+?)\s*[)）]/)
    let pos = ''
    let meaning = ''
    if (parenMatch) {
      const posMeaning = parenMatch[1].trim()
      // 词性通常是 n. / v. / adj. / adv. / prep. / conj. / pron. / num. / art. / int. / vt. / vi. / aux. 等
      // 词性缩写按长度从长到短匹配，避免 num 被识别成 n
      const posMatch = posMeaning.match(/^(adj|adv|prep|conj|pron|num|art|int|vt|vi|aux|det|modal|n|v)\.?\s*/i)
      if (posMatch) {
        pos = posMatch[1].toLowerCase() + '.'
        meaning = posMeaning.slice(posMatch[0].length).trim()
      } else {
        // 没匹配到词性，整体当作释义
        meaning = posMeaning
      }
    }

    return { word, sentence, pos, meaning }
  })

  return { style, lines }
}
