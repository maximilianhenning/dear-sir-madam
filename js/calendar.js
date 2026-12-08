/* Working-day calendar utility: Mon–Fri only, EU-institution holidays excluded.
 * Used for ALL countdowns (Art. 7(3) 15 working days, Art. 8 confirmatory window,
 * 7-working-day clarification window, story deadline). Weekends visibly don't count.
 */
window.DSM = window.DSM || {};

DSM.Calendar = (function () {
  // EU-institution holidays (2026). Good Friday, Easter Monday, Schuman Day etc.
  const HOLIDAYS_2026 = [
    '2026-01-01', // New Year's Day
    '2026-04-03', // Good Friday (EU institutions)
    '2026-04-06', // Easter Monday
    '2026-05-01', // Labour Day
    '2026-05-09', // Schuman Day (EU institutions)
    '2026-05-14', // Ascension Day
    '2026-05-25', // Whit Monday
    '2026-08-15', // Assumption
    '2026-11-01', // All Saints' Day
    '2026-11-11', // Armistice Day
    '2026-12-08', // Immaculate Conception
    '2026-12-25', // Christmas Day
  ];
  const HOLIDAY_SET = new Set(HOLIDAYS_2026);

  function key(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function isWorkingDay(d) {
    const day = d.getDay();
    if (day === 0 || day === 6) return false;
    return !HOLIDAY_SET.has(key(d));
  }
  function nextWorkingDay(d) {
    const nd = new Date(d.getTime());
    do { nd.setDate(nd.getDate() + 1); } while (!isWorkingDay(nd));
    return nd;
  }
  function addWorkingDays(d, n) {
    let cur = new Date(d.getTime());
    if (!isWorkingDay(cur)) cur = nextWorkingDay(cur);
    let added = 0;
    while (added < n) {
      cur = nextWorkingDay(cur);
      added++;
    }
    return cur;
  }
  // exact working minutes (9:00-17:00, Mon-Fri, no holidays) between two instants
  function workingMinutesBetween(a, b) {
    if (!(b > a)) return 0;
    let total = 0;
    const d = new Date(a.getFullYear(), a.getMonth(), a.getDate());
    const endDay = new Date(b.getFullYear(), b.getMonth(), b.getDate());
    while (d <= endDay) {
      if (isWorkingDay(d)) {
        const ds = new Date(d.getTime()); ds.setHours(9, 0, 0, 0);
        const de = new Date(d.getTime()); de.setHours(17, 0, 0, 0);
        const s = Math.max(a.getTime(), ds.getTime());
        const e = Math.min(b.getTime(), de.getTime());
        if (e > s) total += (e - s) / 60000;
      }
      d.setDate(d.getDate() + 1);
    }
    return total;
  }

  function workingDaysBetween(a, b) {
    // count of working days strictly after a, up to and including b
    let count = 0;
    let cur = new Date(a.getTime());
    if (!isWorkingDay(cur)) cur = nextWorkingDay(cur);
    while (cur <= b) {
      if (isWorkingDay(cur)) count++;
      cur.setDate(cur.getDate() + 1);
    }
    return count;
  }
  /* Advance a game clock (Date) by `gameMinutes` of working time.
   * The clock only moves during working days, 09:00–17:00; at Friday 17:00
   * it visibly jumps to Monday 09:00. This is the teaching moment. */
  const DAY_START = 9 * 60, DAY_END = 17 * 60;
  function tick(clock, gameMinutes) {
    let cur = new Date(clock.getTime());
    let remaining = gameMinutes;
    let guard = 0;
    while (remaining > 0 && guard++ < 4000) {
      if (!isWorkingDay(cur)) {
        cur = nextWorkingDay(cur);
        cur.setHours(0, 0, 0, 0);
        cur.setMinutes(DAY_START);
        continue;
      }
      const mins = cur.getHours() * 60 + cur.getMinutes();
      if (mins < DAY_START) { cur.setMinutes(DAY_START); continue; }
      if (mins >= DAY_END) {
        cur = nextWorkingDay(cur);
        cur.setHours(0, 0, 0, 0);
        cur.setMinutes(DAY_START);
        continue;
      }
      const leftInDay = DAY_END - mins;
      const step = Math.min(leftInDay, remaining);
      cur = new Date(cur.getTime() + step * 60000);
      remaining -= step;
    }
    return cur;
  }
  return { isWorkingDay, addWorkingDays, workingDaysBetween, workingMinutesBetween, nextWorkingDay, tick, HOLIDAYS_2026 };
})();
