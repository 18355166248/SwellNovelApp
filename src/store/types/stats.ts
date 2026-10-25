/**
 * 阅读统计类型。
 *
 * 只记录「每天累计阅读秒数」这一份原始数据，连续天数、累计时长、今日已读等
 * 指标都由它派生，避免维护多份易失同步的冗余字段。日期用本地时区的
 * 'YYYY-MM-DD' 作键。
 */
import { readerGrowthMinutes } from '../../utils/readerLevel';

export interface ReadingStats {
  secondsByDate: Record<string, number>;
  /** 接入手记后的逐书阅读天数；旧数据缺少 bookId，不做回填。 */
  secondsByBookAndDate?: Record<string, Record<string, number>>;
  dailyGoalMinutes?: number;
}

export const DEFAULT_DAILY_READING_GOAL_MINUTES = 30;
export const emptyReadingStats: ReadingStats = {
  secondsByDate: {},
  dailyGoalMinutes: DEFAULT_DAILY_READING_GOAL_MINUTES,
};

/** 本地时区的 YYYY-MM-DD。 */
export function dateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface ReadingStatsSummary {
  todayMinutes: number; // 今日阅读分钟
  totalMinutes: number; // 累计阅读分钟
  growthMinutes: number; // 每日封顶后的阅历，不替代真实累计阅读时间
  activeDays: number; // 有阅读记录的天数
  streak: number; // 截至今天（或昨天）的连续阅读天数
  dailyGoalMinutes: number;
  todayGoalProgress: number;
  weekTotalMinutes: number;
  week: Array<{
    date: string;
    label: string;
    minutes: number;
    isToday: boolean;
  }>;
}

/** 从原始 secondsByDate 派生汇总指标。 */
export function summarizeReadingStats(
  stats: ReadingStats,
  now: Date = new Date(),
): ReadingStatsSummary {
  const byDate = stats.secondsByDate;
  const keys = Object.keys(byDate).filter(k => byDate[k] > 0);
  const totalSeconds = keys.reduce((sum, k) => sum + byDate[k], 0);
  const today = dateKey(now);
  const dailyGoalMinutes =
    stats.dailyGoalMinutes && stats.dailyGoalMinutes > 0
      ? stats.dailyGoalMinutes
      : DEFAULT_DAILY_READING_GOAL_MINUTES;

  // 连续天数：从今天往前逐日回溯；今天还没读时允许从昨天起算，不打断已有连续。
  const has = (d: Date) => (byDate[dateKey(d)] ?? 0) > 0;
  const cursor = new Date(now);
  if (!has(cursor)) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (has(cursor)) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const todayMinutes = Math.round((byDate[today] ?? 0) / 60);
  const week = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(now);
    day.setHours(12, 0, 0, 0);
    day.setDate(day.getDate() - (6 - index));
    const key = dateKey(day);
    return {
      date: key,
      label: ['日', '一', '二', '三', '四', '五', '六'][day.getDay()],
      minutes: Math.round((byDate[key] ?? 0) / 60),
      isToday: key === today,
    };
  });

  return {
    todayMinutes,
    totalMinutes: Math.round(totalSeconds / 60),
    growthMinutes: readerGrowthMinutes(byDate),
    activeDays: keys.length,
    streak,
    dailyGoalMinutes,
    todayGoalProgress: Math.min(1, todayMinutes / dailyGoalMinutes),
    weekTotalMinutes: week.reduce((sum, day) => sum + day.minutes, 0),
    week,
  };
}
