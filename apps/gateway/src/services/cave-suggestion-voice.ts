/** A chip must read as the next user turn even without its question mark. */
const question = /怎么|咋|如何|怎样|为啥|哪[个些里种一儿步件部]|什么|谁|多久|多少|有没有|是不是|该不该|我(?:要不要|需不需要|该.+吗)|合适吗|可以吗|行吗|对吗|正常吗|会同时.+吗|一定要.+吗|还有(?:别的|其他)(?:可能|办法|原因|说法|选择)吗|我要再.+吗|你觉得(?:这样说|这么说|这种说法|这句话)?(?:自然|合适|妥当|清楚|怎么样|可行)|如果.+呢|要是.+呢/u;
const request = /(?:能|可以)(?:再)?(?:复述|一次只问我)|让我(?:先)?(?:缓|歇|静|想|说|讲)|(?:能不能|可不可以|能否|可以)(?:先)?(?:别|不|不要)(?:急着)?(?:分析|给建议|讲道理)|帮我|帮助我|陪我|跟我练|和我练|带我|给我|教我|告诉我|听我|(?:^|[，。！])(?:请)?你?(?:可不可以|可以|能不能|能否|可否|能)?(?:再|先|也)?(?:举个|举例|示范|解释|展开|换个|换种|说得|讲得|讲讲|说说看|分析一下|具体说)|(?:可以|能|能不能|可不可以)(?:再|先)?(?:把|用|扮演|不分析).+吗/u;
const discussion = /我可以(?:慢慢|先)(?:说|讲|聊)|我想(?:先|再|慢慢)?(?:聊|讲|问|听|说|知道|了解|弄清|理清|试|练|学|看看)/u;

// Only remove second-person references that clearly address the assistant.
// Other occurrences, including a second question after a valid request, fail.
const asksAssistant = /你(?:能不能|可不可以|可以|能否|可否|能|愿意|方便)?(?:再|先|也)?(?:听我|让我|帮我|帮助我|教我|陪我|带我|给我|为我|和我练|跟我练|告诉我|示范|举例|举个|解释|展开|说的|提到的|问到的|刚才说的)|你觉得(?:这样说|这么说|这种说法|这句话)?(?:自然|合适|妥当|清楚|怎么样|可行)|用你的话|说说你听到的/gu;
const assistant = /你|您|我建议|要不要我|需要我|我来帮|我可以帮|我能帮|我陪|我在听|我理解|我懂|我会陪|我们(?:可以|一起|先来)/u;
const menu = /作为|用户|来访者|当事人|建议回复|选项[一二三]|回复[一二三]/u;
const coaching = /不妨|建议先|别担心|别着急|不用担心|没关系|辛苦了|抱抱/u;
const interview = /还有(?:别的|其他)(?:问题|想聊|想说)|愿不愿意|愿意(?:聊|说|分享|试)|想(?:先|再)?(?:聊|说|分享|试试)(?:一聊|一说|聊|说)?(?:哪|什么|吗)|能说说|可以说说|想听听吗|试试看吗|试试吗/u;
// Check clause starts before stripping the addressee. A request like
// “帮我想想怎么说” must not be confused with a prompt for disclosure.
const elicitation = /(?:^|[，。？！：?!])(?:那|现在|当下|目前|此刻|接下来)?(?:最想|最在意|最希望|最担心|准备好|(?:能不能|可以|能)(?:先|再)?讲讲.{0,12}(?:发生|经历|遇到)|需不需要帮忙|需要帮忙|(?:先|再)?(?:说说|说一说|聊聊|讲讲看|分享一下))/u;
const leadingAdvice = /(?:^|[，。？！：?!])(?:那|现在|也许|不如)?(?:要不|不如|(?:为什么|怎么|何)不(?:先|试|从|把|跟|去|直接|考虑)|(?:可以)?先(?:想想|想一想|试试|试着|问问|看看|梳理|回忆)|试着先)/u;

// In an explicit example request, “说说” can introduce a comparison.
// Other follow-up clauses still undergo the disclosure check.
const comparison = /^你?(?:能不能|能|可以|可不可以)(?:再)?(?:举(?:一|两)?个例子|举例|示范一下)，说说(?=[\p{Script=Han}]{1,20}(?:有什么(?:不同|区别|差别)|差在哪[里儿]?|哪[里儿]不一样|怎么(?:区分|分辨)|的区别(?:是什么)?)(?:吗|呢)?[？?]?$)/u;
const personal = /最近|当时|发生|经历|自己|上次|以前|过去|刚才|亲身|感受过|遇到|那次/u;
const declaration = /我(?:们)?(?:被|已|曾|之前|一直|昨晚|昨天|其实|就是|很|特别|真的|感到|害怕|患有|决定|必须|一定|受过|怀孕)|我和.{1,8}(?:已|曾|决定)|(?:你|我|他|她|对方)(?:必须|肯定|一定要|只能|就是|绝对)|(?:我想|我要|应该|立刻|马上)(?:分手|离婚|绝交)/u;
const assumedFact = /(?:^|[，。？！：?!])(?:其实|可是|但是|那|现在|最近)?我(?:们|(?!们))(?!(?:想|打算)(?:慢慢说|慢慢讲|慢慢聊|讲|试|问|先|再|练|听|知道|弄|理|聊|学|说|看看|了解)|该|能|可以|怎么|怎样|如何|要怎么|要是|应该|需不需要|是否|要不要|是不是|还可以|还能|还需要|现在怎么|要再|如果|的)/u;
const history = /(?:^|[，。？！：?!])(?:刚(?:和|被|才被)|昨晚|昨天|上个?(?:月|星期|礼拜|周)|去年|前天|前几天|刚刚|刚才和|已经|曾经|被|患上|确诊)|(?:^|[，。？！：?!])(?:他|她|对方|我的).{0,10}(?:骗了|打了|出轨|背叛|分手了|离婚了)/u;

export function isUserVoice(item: string): boolean {
  const text = item.replace(/\s/gu, "").replace(/妳/gu, "你").replace(/,/gu, "，");
  const line = text.replace(/[^\p{Script=Han}]/gu, "");
  if (declaration.test(line) || assumedFact.test(text) || history.test(text) || leadingAdvice.test(text)) return false;
  if (elicitation.test(text) && (!comparison.test(text) || personal.test(line))) return false;
  const rest = line.replace(asksAssistant, "");
  if (assistant.test(rest) || menu.test(rest) || coaching.test(rest) || interview.test(rest)) return false;
  return question.test(text) || request.test(text) || discussion.test(text);
}
