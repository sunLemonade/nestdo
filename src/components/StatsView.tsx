import { useMemo } from 'react';
import { parseDateKey, weekdayOfKey } from '../core/dates';
import { computeStats, type DailyStat } from '../core/stats';
import type { AppState } from '../core/types';
import { useI18n, type MessageKey } from '../i18n';
import { formatDateShort, formatDuration } from '../i18n/format';

const WEEKDAY_LABEL_KEYS: Record<number, MessageKey> = {
  1: 'calendar.weekday.1',
  2: 'calendar.weekday.2',
  3: 'calendar.weekday.3',
  4: 'calendar.weekday.4',
  5: 'calendar.weekday.5',
  6: 'calendar.weekday.6',
  0: 'calendar.weekday.0',
};

interface StatsViewProps {
  state: AppState;
  today: string;
}

function heatLevel(day: DailyStat): number {
  if (day.completed === 0 && day.focusMs === 0) {
    return 0;
  }
  const points = day.completed + day.focusMs / 600_000;
  if (points >= 5) {
    return 4;
  }
  if (points >= 3) {
    return 3;
  }
  if (points >= 1.5) {
    return 2;
  }
  return 1;
}

function StatCard({
  title,
  completed,
  focusMs,
}: {
  title: string;
  completed: number;
  focusMs: number;
}) {
  const { lang, t } = useI18n();
  return (
    <article className="stats-card">
      <h3 className="stats-card-title">{title}</h3>
      <div className="stats-card-metric">
        <span className="stats-card-value">{t('stats.completionsValue', { count: completed })}</span>
        <span className="stats-card-label">{t('stats.completed')}</span>
      </div>
      <div className="stats-card-metric">
        <span className="stats-card-value">{formatDuration(lang, focusMs)}</span>
        <span className="stats-card-label">{t('stats.focusTime')}</span>
      </div>
    </article>
  );
}

export function StatsView({ state, today }: StatsViewProps) {
  const { lang, t } = useI18n();
  const stats = useMemo(() => {
    const now = parseDateKey(today).getTime() + 12 * 3_600_000;
    return computeStats(state, now);
  }, [state, today]);

  const leadingBlanks = (weekdayOfKey(stats.days[0]?.date ?? today) + 6) % 7;
  const totalCells = Math.ceil((leadingBlanks + stats.days.length) / 7) * 7;
  const trailingBlanks = totalCells - leadingBlanks - stats.days.length;
  const noData = stats.totalCompleted === 0 && stats.totalFocusMs === 0;

  return (
    <div className="stats">
      <div className="stats-cards">
        <StatCard title={t('stats.today')} completed={stats.todayCompleted} focusMs={stats.todayFocusMs} />
        <StatCard title={t('stats.week')} completed={stats.weekCompleted} focusMs={stats.weekFocusMs} />
        <StatCard
          title={t('stats.total')}
          completed={stats.totalCompleted}
          focusMs={stats.totalFocusMs}
        />
        <article className="stats-card">
          <h3 className="stats-card-title">{t('stats.streak')}</h3>
          <div className="stats-card-metric">
            <span className="stats-card-value">
              {t('stats.streakDays', { count: stats.streakDays })}
            </span>
            <span className="stats-card-label">{t('stats.streak')}</span>
          </div>
        </article>
      </div>

      {noData && <p className="stats-empty">{t('stats.noData')}</p>}

      <section className="stats-heatmap-section">
        <h2 className="stats-section-title">{t('stats.heatmapTitle')}</h2>
        <div className="stats-heatmap-wrap">
          <div className="stats-weekday-labels" aria-hidden="true">
            {[1, 2, 3, 4, 5, 6, 0].map((weekday) => (
              <span key={weekday} className="stats-weekday-label">
                {(weekday === 1 || weekday === 3 || weekday === 5) &&
                  t(WEEKDAY_LABEL_KEYS[weekday] ?? 'calendar.weekday.1')}
              </span>
            ))}
          </div>
          <div className="stats-heatmap" role="grid" aria-label={t('stats.heatmapTitle')}>
            {Array.from({ length: leadingBlanks }, (_, index) => (
              <span
                key={`lead-${index}`}
                className="heatmap-cell heatmap-cell--blank"
                aria-hidden="true"
              />
            ))}
            {stats.days.map((day) => {
              const level = heatLevel(day);
              const dateLabel = formatDateShort(lang, day.date, today);
              const description = t('stats.heatmapCell', {
                date: dateLabel,
                completed: day.completed,
                focus: formatDuration(lang, day.focusMs),
              });
              return (
                <span
                  key={day.date}
                  role="gridcell"
                  className={`heatmap-cell heatmap-cell--${level}${
                    day.date === today ? ' heatmap-cell--today' : ''
                  }`}
                  title={description}
                  aria-label={description}
                />
              );
            })}
            {Array.from({ length: trailingBlanks }, (_, index) => (
              <span
                key={`trail-${index}`}
                className="heatmap-cell heatmap-cell--blank"
                aria-hidden="true"
              />
            ))}
          </div>
        </div>
        <div className="stats-legend">
          <span>{t('stats.less')}</span>
          {[0, 1, 2, 3, 4].map((level) => (
            <span
              key={level}
              className={`heatmap-cell heatmap-cell--${level}`}
              aria-hidden="true"
            />
          ))}
          <span>{t('stats.more')}</span>
        </div>
      </section>
    </div>
  );
}
