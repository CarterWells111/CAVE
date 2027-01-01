import type { SampleJourney } from "./catalog";

export const DESIRE_JOURNEY: SampleJourney = {
  id: "desire",
  title: "旅程 02",
  subtitle: "理解我的性欲",
  statusLabel: "试读 · 待专业复核",
  icon: "moon-outline",
  preview: false,
  compactReading: true,
  pages: [
    {
      kind: "introduction",
      title: "你会有「想要」的时候吗？",
      body: "有一次，小编听身边几个女生聊起性欲，才发现大家对这件事的看法差得还挺远。\n\n有人觉得自己好像天生就对性很感兴趣，光是想想就有点兴奋。有人偶尔才有点兴致。也有人一直觉得，性就是为了传宗接代，从来没想过「我自己想不想」。\n\n我们把对性体验或性愉悦的兴趣和渴望，叫作性欲。\n\n一直没有过这样的渴望，自己也觉得自在，完全可以是正常的。就算你只是好奇，也欢迎你接着读。",
      cards: [
        {
          title: "我很少有这种感觉，多久一次才正常？",
          body: "性欲没有规定的次数。有人常常会想，有人偶尔才想起，也有人一直没什么兴趣。\n\n同一个人也会有变化。最近特别累、压力大的时候，可能就少了些兴致。",
        },
      ],
      sources: [
        { label: "维州卫生厅 · 性欲的个体差异（英文原文）", url: "https://www.betterhealth.vic.gov.au/health/healthyliving/libido" },
        { label: "NHS · 影响性欲的因素（英文原文）", url: "https://www.nhs.uk/symptoms/loss-of-libido/" },
      ],
    },
    {
      kind: "content",
      title: "我只是在看科普，怎么下面就湿了？",
      body: "有个女生在网上搜了搜「性爱到底是什么感觉」，点开了一篇科普文章。\n\n读到一半，忽然觉得下面有点湿。往上翻了两段，又看到了刚读过的那个词——阴道润滑。\n\n「咦，这就是文章里说的那种感觉吗？我明明只是好奇，难道我也想要了？」\n\n性兴奋时，阴道口可能会变得湿润。平时的阴道分泌物也会让那里有点湿。单凭湿不湿，还说不准自己心里想不想。",
      cards: [
        {
          title: "那我心里很想，下面却没湿呢？",
          body: "也会有这样的情况。心里已经有了期待，身体的变化却不太明显。\n\n比如，光是想象就让你觉得兴奋，即使没感觉到湿润，那份期待也是真实的。",
        },
      ],
      sources: [
        { label: "NHS · 性欲与性唤起（英文原文）", url: "https://www.sexualhealthoxfordshire.nhs.uk/services/psychosexual-therapy/desire-arousal/" },
        { label: "NHS · 日常阴道分泌物（英文原文）", url: "https://www.nhs.uk/symptoms/vaginal-discharge/" },
      ],
    },
    {
      kind: "end",
      title: "性欲也可以只是一点期待",
      body: "「我想知道性爱是什么感觉。」\n\n这可以只是好奇。有时候，好奇里还藏着另一个念头。\n\n「我也想感受一下那种快乐。」\n\n也许你想摸摸自己的身体，也许只想在脑海里再回味一会儿。哪怕身体没什么明显的反应，这份对性愉悦的期待也可以是性欲。",
      cards: [
        {
          title: "喜欢想象，现实里也会想试吗？",
          body: "不一定。比如，小说写到「灯灭了」，下一行就到了「第二天清晨」。你索性合上书，自己把中间那段补上了。\n\n你可以很享受这段想象，也很清楚，现实里自己一点都不想试。",
        },
        {
          title: "没有过性幻想，也会有性欲吗？",
          body: "会呀。比如，有人偶尔会想摸摸自己的身体，享受那种性愉悦。至于脑海里，一幅画面都没有。\n\n有时，这份渴望简单到只有一句「我想再感受一下」。",
        },
      ],
      footer: "好啦，读到这里，你已经知道性欲可以有这么多种样子了。\n\n不用急着弄清楚自己有没有。也许哪天，在一个让你觉得安心、放松的时刻，你会忽然察觉到心里那一点点期待。\n\n如果一直没有这样的感觉，也没关系。",
      sources: [
        { label: "维州卫生厅 · 性欲与想象（英文原文）", url: "https://www.betterhealth.vic.gov.au/health/healthyliving/libido" },
      ],
    },
  ],
};
