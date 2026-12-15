import React from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';

const TONES = ['kpi-0','kpi-1','kpi-2','kpi-3','kpi-4','kpi-5','kpi-6','kpi-7','kpi-8','kpi-9'];

// How many characters a figure may have before it needs more room than half a phone row.
// "1,250.00" is already 8 characters, so any real money amount gets a whole row on a phone.
const LONG_VALUE_CHARS = 8;

/** Font size (px) that keeps a figure of this length on one line, on a phone row and on a wider card. */
function valueSizes(text, ownRow) {
  const n = text.length;
  const desktop = n <= 9 ? 26 : n <= 11 ? 23 : n <= 13 ? 20 : n <= 16 ? 17 : 15;
  const phone = ownRow ? (n <= 13 ? 28 : n <= 17 ? 24 : 20) : (n <= 6 ? 26 : 22);
  return { desktop, phone };
}

export default function KpiCard({ label, value, emphasize = false, warn = false, icon, hint, trend, index = 0, wide, to }) {
  const text = String(value ?? '');
  // `wide` can force it either way; by default a long figure takes the whole row on a phone.
  const ownRow = wide ?? text.length >= LONG_VALUE_CHARS;
  const sizes = valueSizes(text, ownRow);
  const tone = TONES[Math.abs(index) % TONES.length];
  const valColor = warn ? '#c0392b' : emphasize ? '#3a6040' : 'var(--text)';
  const iconBg   = warn ? 'rgba(220,80,60,0.1)' : emphasize ? 'rgba(90,150,90,0.12)' : 'var(--kpi-accent-soft, rgba(163,166,118,0.18))';
  const iconCol  = warn ? '#c0392b' : emphasize ? '#3a6040' : 'var(--kpi-accent, #a3a676)';
  const accentColor = warn ? '#e07070' : emphasize ? '#5e7852' : 'var(--kpi-accent, #a3a676)';

  // With `to` the whole card is a link (e.g. Revenue opens its detail page); the grid cell is then the link itself.
  const span = ownRow ? 'max-sm:col-span-full' : '';
  const card = (
    <div
      className={`group relative overflow-hidden rounded-xl border shadow-kpi transition duration-150 hover:shadow-raised ${to ? 'h-full cursor-pointer' : span} ${tone}`}
    >
      {/* Top accent stripe */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[3px] opacity-70 transition-opacity group-hover:opacity-100"
        style={{ background: accentColor }}
      />

      <div className="px-4 py-3.5">
        <div className="flex items-start justify-between gap-2">
          <p
            className="truncate text-[11px] font-bold uppercase tracking-widest"
            style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-ui)' }}
            title={label}
          >
            {label}
          </p>
          {icon && (
            <span
              className="-mt-0.5 shrink-0 rounded-lg p-1.5"
              style={{ background: iconBg, color: iconCol }}
            >
              <Icon name={icon} size={13} strokeWidth={2} />
            </span>
          )}
        </div>

        <p
          className="kpi-value mt-2 truncate font-bold leading-tight tabular"
          style={{
            color: valColor,
            fontFamily: 'var(--font-heading)',
            letterSpacing: '-0.01em',
            '--kpi-fs-phone': `${sizes.phone}px`,
            '--kpi-fs-wide': `${sizes.desktop}px`,
          }}
          title={text}
        >
          {value}
        </p>

        {(hint || trend) && (
          <div
            className="mt-1.5 flex items-center gap-1 text-[11px]"
            style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-ui)' }}
          >
            {trend != null && trend !== 0 && (
              <span style={{ color: trend > 0 ? '#3a6040' : '#c0392b' }}>
                <Icon name={trend > 0 ? 'trendUp' : 'trendDown'} size={12} />
              </span>
            )}
            {hint && <span className="truncate">{hint}</span>}
          </div>
        )}
      </div>
    </div>
  );
  return to ? (
    <Link to={to} className={`block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-sage-500 ${span}`} aria-label={`${label}: ${text} - open details`}>
      {card}
    </Link>
  ) : card;
}
