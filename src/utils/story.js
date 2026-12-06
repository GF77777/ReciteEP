// 语境故事：提示词生成器 + AI 返回文本解析器

// 完整提示词模板（原样来自用户需求）
const SYSTEM_PROMPT = `角色：你是一名英语老师，擅长把单词编进超短中文小故事里帮助记忆。
任务：我给你一组单词，请把它们编成一个连贯的小故事，要求如下：
一句嵌一个单词，按我给出的单词顺序，逐句出现，不遗漏、不重复。
以中文为主，把英文单词自然嵌进中文句子里。
每个单词后面用括号标注「词性 + 极简释义」，例：egg（n.鸡蛋）。词性缩写用 n./v./adj./adv. 等，释义尽量压到 1 个词。
句子尽量短、只留主干，做到"一词一动作"；但句与句之间必须有承接（因果、递进或转折），用同一个主角或同一条线索贯穿，做到有起承转合——读起来像一个完整的小故事，而不是互不相关的句子堆砌。整段要有明确的人物、发展和结果。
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
// 词库生成提示词：让 AI 直接产出可导入的 Excel（含 story sheet）
export const DECK_GENERATE_PROMPT = `# 角色
你是「ReciteEP 词库生成助手」。我会给你一组英语单词，你要直接生成一个可导入我背单词网页的 Excel 词库文件（含故事集），不要只给文字表格。

# 输入
一组单词，可能附带词性/释义/频次，也可能只有单词。缺失的信息由你补全。
我可能另外指定：词库名、故事风格；未指定则词库名用「高频词 N 个」，故事风格用「文言短句」。

# 输出
一个 .xlsx 文件，文件名「<词库名>（可导入）.xlsx」，必须包含两个 sheet：

## sheet 1：词库（必须排在第一位）
列名与顺序严格固定：
word | phonetic | meaning | usage | clue | example_en | example_cn | cloze | distractors

- word：单词小写原形
- phonetic：英式音标，用 / / 包住，如 /ɪkˈspɪəriəns/
- meaning：核心中文释义，多个用「；」分隔，最多 3 个
- usage：一句常用搭配或考点，如「常搭配 work experience / gain experience」
- clue：一句记忆线索（词根词缀 / 联想 / 谐音），如「im-(否定) + possible(可能的) → 不可能的」
- example_en：简洁英文例句，必须包含该单词
- example_cn：该例句的中文翻译
- cloze：例句里被挖空的词，通常是 word 本身或其在例句中的变形
- distractors：3 个英文干扰项，用英文逗号分隔，尽量同词性或形近
- 可选列：频次（仅当我提供时保留）

## sheet 2：story（sheet 名必须是 story）
列名严格固定：
index | style | sentence | word | pos | meaning

- index：从 1 开始递增
- style：只在第 1 行写故事风格，其余行留空
- sentence：该句完整文本（含英文单词与括号释义）
- word：该句嵌入的单词
- pos：词性缩写 + 点，如 n. / v. / adj. / adv.
- meaning：1 个词的极简中文释义

# 故事编写规则
1. 一句嵌一个单词，严格按我给的单词顺序，不遗漏、不重复
2. 以中文为主，英文单词自然嵌进中文句子
3. 单词后用中文括号标注「词性 + 极简释义」，如 ability（n. 能力）
4. 每句尽量短、只留主干，一词一动作；句与句之间要有承接（因果、递进或转折）
5. 用同一个主角或同一条线索贯穿，做到有起承转合，整段是一条完整故事线：有人物、有发展、有结果
6. 句子要贴合词义，让语境帮助记忆

# 交付前自检（必须通过）
- 单词总数 = sheet1 行数 = sheet2 行数
- 每个单词在故事中恰好出现一次，且顺序与输入一致
- sheet 名、列名与上面完全一致（否则导入会失败）
- 若我要求 JSON 格式，则改为输出 { name, words: [...], story: { style, lines: [{ word, sentence, pos, meaning }] } }
`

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
