// What a hunt left early has to say, and never says outright: two riddles on the end screen, about what
// this squad has not found out yet, and in the lobby a word on what it has done to the next hunt. No
// rule is ever named here (tests/whispers.test.mjs).
//
// `knows`: how far the squad has come, by which a riddle is chosen: { open: the bunker is, posts: how many
// it has woken, dark: the Boss has fallen once, fallen: for good, cores: how many the squad takes along,
// rival: the other one has one }.

// id, when it is worth saying, and the ways to say it.
export const RIDDLES = [
  { id: "lamps", when: ({ open }) => !open, lines: ["门边有三盏灯，三种颜色。它们等的不是人。", "地下的门只数颜色。数到三，它才肯醒。"] },
  { id: "gave", when: ({ open, cores }) => !open && cores > 0, lines: ["你带走的那样东西，在门前比在口袋里更亮。", "有的东西要还回去，才算真的拿到。"] },
  { id: "walls", when: ({ posts }) => posts < 1, lines: ["有些墙在听。走近了，它也会答，只是不说第二遍。", "屋子里有东西偶尔闪一下。它认得你要找的人。"] },
  { id: "warmth", when: ({ posts, open }) => posts > 0 && !open, lines: ["手里握着别人的时间，墙就愿意再开一次口。", "同一面墙不会答你两次。换一面，再带点什么去。"] },
  { id: "hanging", when: ({ open }) => !open, lines: ["悬着的人里，有三个揣着钟。他们一落地，天就黑得慢些。", "一声、两声、三声。听清是谁，就知道还缺谁。"] },
  { id: "unlit", when: ({ open }) => !open, lines: ["北面那栋楼从不点灯。越黑的地方，越有人在等。", "没有灯的走廊里，钟走得最响。"] },
  { id: "others", when: ({ rival }) => rival, lines: ["你缺的那一个，也许正在对面的口袋里走着。"] },
  { id: "twice", when: ({ open, dark, fallen }) => open && !dark && !fallen, lines: ["它第一次倒下，只是为了把灯关掉。", "楼下那位要死两次。第二次，你看不见。"] },
  { id: "dark", when: ({ dark }) => dark, lines: ["灯灭以后，它在找你。让它先出声。", "黑暗里它总会出声。听见一次，就知道它往哪边去了。"] },
  { id: "fallen", when: ({ fallen }) => fallen, lines: ["它已经倒下了。它守着的那一样，还躺在原处。", "最后那扇门后面，差的只是有人弯下腰去。"] },
  { id: "truth", when: () => true, lines: ["你们活着出来了，答案还在下面。", "带得走的都不是真相。真相是它守着的那一样。"] },
];

// What the lobby says once: the clock was turned back, and the world is not the one they left.
export const ECHOES = {
  // with time cores
  cores: [
    ["刻度退了几格", "大厅的钟比你的表慢。没有人碰过它。\n你带出来的东西还在走，那边的人会晚一点等到天黑。"],
    ["同一个黄昏", "窗外的天色，你记得已经暗过一次。\n少了几声心跳，那里正把缺口慢慢补上。"],
    ["它想起了你", "有人把这一天往回翻了一小页。\n页边留着指印，下次翻开，字句未必还是原样。"],
    ["迟到的钟声", "钟声在你们身后响起，数目不对。\n拿走一颗星，夜空总要重新排过。"],
  ],
  // with none
  none: [["原来的黄昏", "那边的钟照旧走着，像没有人来过。\n你的口袋很轻，它也就没有回头。"]],
};

const at = (list, n) => list[((n % list.length) + list.length) % list.length];

/** Two riddles for a squad that `knows` so much. n: a number that differs from hunt to hunt. */
export function riddlesFor(knows, n = 0) {
  const open = RIDDLES.filter((riddle) => riddle.when(knows)), first = at(open, n), rest = open.filter((riddle) => riddle !== first);
  const second = rest.length ? at(rest, Math.floor(n / open.length) + n) : null;
  return [first, second].filter(Boolean).map(({ lines }) => at(lines, Math.floor(n / 2)));
}

/** { title, text }: what the lobby says after a hunt left early with that many time cores. */
export function echoFor(cores, n = 0) {
  const [title, text] = at(cores > 0 ? ECHOES.cores : ECHOES.none, n);
  return { title, text };
}
