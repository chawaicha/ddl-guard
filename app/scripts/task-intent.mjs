/**
 * 剪贴板「这是不是一条任务」的本地筛选。
 *
 * 剪贴板里大部分内容不是任务：聊天、链接、验证码、代码、AI 回答、感想。
 * 平台的定时任务以前会把它们也丢给模型，模型又倾向于「总能编出一条任务」。
 * 所以在进模型之前先做一道便宜、可解释、可测试的意图分类：
 *
 *   - 明确的待办/通知词（截止、提交、作业、开会、接龙…）→ 收
 *   - 只有寒暄/链接/数字/代码/表情 → 丢
 *   - 没命中但像「买牙膏」「取快递」这种短动作 → 收
 *   - 其余 → 丢，并在 clip-skipped.jsonl 留原因
 *
 * 纯函数，不联网。面板和 clip-worker 共用同一套判断，避免两边口径不同。
 */

const STRONG =
  /截止|deadline|ddl|提交|报名|作业|考试|测验|会议|开会|通知|公告|接龙|签到|打卡|学习通|雨课堂|超星|答辩|实验报告|论文|报告|材料|附件|邮箱|邮件|打印|手写|盖章|签名|命名|带齐|带好|集合|上课|补课|调课|班会|讲座|活动|志愿|体测|选课|缴费|注册|实习|面试|笔试|复习|预习|期末|期中|四六级|竞赛|小组|汇报|展示/gi;

const WEAK =
  /交|时间|地点|明天|后天|今晚|明早|上午|下午|晚上|周[一二三四五六日天]|星期|点前|记得|必须|需要|要求|准备|完成|交到|带到|带上|别忘|注意|叫我|提醒我|叫一声/gi;

const DATEISH =
  /(?:\d{1,2}\s*[:：]\s*\d{2})|(?:周[一二三四五六日天])|(?:星期[一二三四五六日天])|(?:今天|明天|后天|今晚|明早|上午|下午|晚上)|(?:\d{1,2}\s*点)|(?:月\s*\d{1,2}\s*[日号])/;

const ACTION_START =
  /^(买|去|取|拿|找|写|做|改|发|交|打|预约|订|还|带|准备|复习|预习|完成|联系|问|确认|打印|填|签|盖章|提交|报名|参加|下载|上传|整理|检查|备份|续费|充值|退货|寄|送)/;

const NOISE =
  /^(收到|好的?|好|嗯+|哦+|噢+|谢谢|多谢|感谢|在吗|有人吗|哈+|哈哈哈+|嘿+|？+|\?+|1|\+1|打卡|签到|已读|ok|okay|没问题|可以|行|晚安|早安|早|辛苦了|不客气|没事)[。.!！?？~～]*$/i;

const SENSITIVE = /密码|口令|password|passwd|secret|token|api[_\-\s]?key|sk-[A-Za-z0-9]{8,}|身份证|银行卡|私钥|private\s*key/i;

/* 产品反馈 / 改代码的指令，不是生活任务：
   「在“待确认”页面勾选确认的任务，现在不会进到“已完成”列表里」
   「把按钮改成…」「这个功能刷新后没显示」都同时命中「界面词 + 问题/修改动词」。 */
const META_UI =
  /(页面|列表|按钮|勾选|输入框|复选框|提示词|代码|接口|数据库|面板|弹窗|功能|回收站|备忘|待确认|已完成|bug|报错|异常)/i;
const META_VERB =
  /(不会|没有|没|显示|改成|修复|刷新|进到|变成|为什么|怎么|我希望|我想要|能不能|发给|乱解析|加个|加上|找不到)/;

export function classifyClipboard(text, { srcApp = "", srcWindow = "" } = {}) {
  const raw = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  if (!raw) return { ok: false, reason: "empty" };
  if (raw.length < 3) return { ok: false, reason: "too_short" };
  if (raw.length > 4000) return { ok: false, reason: "too_long" };
  if (SENSITIVE.test(raw)) return { ok: false, reason: "sensitive" };
  if (NOISE.test(raw)) return { ok: false, reason: "noise" };
  if (/^(https?:\/\/|www\.)\S+$/i.test(raw)) return { ok: false, reason: "link_only" };
  if (/^\d{1,8}$/.test(raw)) return { ok: false, reason: "digits_only" };
  if (/^[\d\s.+\-*/()（）=<>^%]+$/.test(raw)) return { ok: false, reason: "math_only" };

  // 界面反馈 / 改代码的指令：界面词和「不会/改成/修复/刷新」同时出现时，不收
  if (META_UI.test(raw) && META_VERB.test(raw)) return { ok: false, reason: "meta_instruction" };
  if (/提示词|发给你的|乱解析/.test(raw)) return { ok: false, reason: "meta_instruction" };

  // 代码/HTML/JSON 片段：符号占比较高，且没有中文任务词
  const symbols = (raw.match(/[{}[\]();=<>|\\`$#@]/g) || []).length;
  if (symbols >= 6 && symbols / raw.length > 0.12) return { ok: false, reason: "code_like" };
  if (/^(<!doctype|<html|<\?xml|function\s|const\s|let\s|var\s|class\s|import\s)/i.test(raw)) {
    return { ok: false, reason: "code_like" };
  }

  // 纯英文长文 / 单行无标点且没有任务词，多半是随手复制的句子
  const hasCjk = /[\u4e00-\u9fa5]/.test(raw);
  const strong = (raw.match(STRONG) || []).length;
  const weak = (raw.match(WEAK) || []).length;
  const dateish = DATEISH.test(raw);

  if (strong > 0) return { ok: true, reason: "strong_cue", score: strong + weak };
  // 「记得带课本」「别忘了盖章」本身就是提醒句式，不需要再等到两个弱词
  if (/^(记得|别忘了?|别忘|注意)/.test(raw)) return { ok: true, reason: "reminder_cue", score: 1 };
  if (weak >= 2) return { ok: true, reason: "weak_cues", score: weak };
  if (dateish && (weak >= 2 || ACTION_START.test(raw))) {
    return { ok: true, reason: "date_and_action", score: weak + 1 };
  }
  if (ACTION_START.test(raw) && raw.length <= 24 && hasCjk) {
    return { ok: true, reason: "short_action", score: 1 };
  }
  // 有任务词但被前面的 noise 拦掉的，不在这里救：宁可少建，也不要建垃圾任务
  return { ok: false, reason: "no_task_cue" };
}
