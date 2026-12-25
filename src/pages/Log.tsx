// แท็บบันทึก · รายรับ-รายจ่าย (บอร์ด LogCalendar / LogCalendarDark): งบรายวัน · สรุปรอบ · ปฏิทินรอบ · รายการของวัน
import { formatWhole } from '../calc/money';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { LogEntry, Month } from '../db/types';
import { appCycle, addDays, addMonths, cycleOf, cycleRange, daysBetween, localToday, thaiDate } from '../calc/dates';
import { expectedPayDate } from '../calc/payday';
import { planTotals } from '../calc/plan';
import { goalAwareAmountOf } from '../calc/goals';
import { entryCycle, expensesIn, fundedItems, offBudgetTotal } from '../calc/log';
import { cycleForDate, calendarCells, dailyBudgetParts, heroBudget, dayTotals, effectiveStart, planLabelOf, salaryEvent } from '../calc/logView';
import { Icon } from '../components/Icon';
import { db } from '../db/db';
import { startCycleEarly } from '../db/actions';
import { BillList } from './bill/BillList';
import { baht } from './goals/goalUi';
import { thaiMonthLong } from './plan/planUi';
import { CatIcon, catStyle } from './log/catIcon';
import { useLogData, dayFull, type LogData } from './log/useLogData';
import { EntrySheet } from './log/EntrySheet';
import { weekday } from '../calc/payday';

export const dm = (d: string) => thaiDate(d).split(' ').slice(0, 2).join(' ');
const WD = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'];
/** ยอดเหลือยาว (หลักหมื่นมีสตางค์) ย่อให้พอดีช่องซ้ายที่ 375 */
const heroFont = (t: string) => (t.length >= 10 ? 32 : t.length >= 9 ? 36 : t.length >= 8 ? 40 : undefined);

export default function Log() {
  const [sp] = useSearchParams();
  if (sp.get('tab') === 'bill') return <BillList tabs={<Tabs bill />} />;
  return <LogCalendar />;
}

function Tabs({ bill }: { bill?: boolean }) {
  return (
    <div className="lg-tabs" role="tablist" aria-label="มุมมองบันทึก">
      <Link to="/log" role="tab" aria-selected={!bill} replace>รายรับ-รายจ่าย</Link>
      <Link to="/log?tab=bill" role="tab" aria-selected={!!bill} replace>บิลแชร์</Link>
    </div>
  );
}

function LogCalendar() {
  const data = useLogData();
  const nav = useNavigate();
  const today = localToday();
  const [cycleSel, setCycle] = useState<Month | null>(null);
  const [daySel, setDay] = useState<string | null>(null);
  const [open, setOpen] = useState<LogEntry | null>(null);
  const [tip, setTip] = useState(false);
  const [budOpen, setBudOpen] = useState(false);
  const [startAsk, setStartAsk] = useState(false);
  if (!data?.settings) return null;
  const s = data.settings;
  // รอบปัจจุบันของหน้าบันทึก: นับเงินเดือนที่เข้าก่อนกำหนด (กดยืนยันแล้ว) ด้วย
  const cur = appCycle(today, s.pay, s.startCycle) > cycleForDate(today, s.pay, data.receipts) ? appCycle(today, s.pay, s.startCycle) : cycleForDate(today, s.pay, data.receipts);
  const cycle = cycleSel ?? cur;
  // เงินเดือนเข้าก่อนกำหนด (กดยืนยันแล้ว) → รอบเริ่มวันที่เงินเข้า
  const r = { ...cycleRange(cycle, s.pay), start: effectiveStart(cycle, s.pay, data.receipts) };
  const isCur = cycle === cur;
  const amountOf = goalAwareAmountOf(data.goals, data.items, data.adjustments, cur);
  const funded = fundedItems(data.items, cycle, amountOf);
  const catOf = (id: string) => data.categories.find((c) => c.id === id);

  const inCycle = data.entries.filter((e) => entryCycle(e, s.pay) === cycle);
  const exp = expensesIn(data.entries, cycle, s.pay);
  const parts = dailyBudgetParts(data.groups, data.items, exp, cycle, amountOf);
  const hero = heroBudget(parts, inCycle, funded);
  const { budget, remaining } = hero;
  const notStarted = isCur && today < r.start; // ตั้งรอบเริ่มใช้แอปไว้ล่วงหน้า ยังไม่ถึงวันแรก
  const daysLeft = notStarted ? daysBetween(r.start, r.end) + 1 : isCur ? daysBetween(today, r.end) + 1 : 0; // นับรวมวันนี้ (เจ้าของขอ 25 พ.ย. 69)
  const perDay = Math.round(remaining / Math.max(daysLeft, 1));

  // เงินเดือนของรอบ (ไม่ได้จดเป็นรายการ)
  const rec = data.receipts.find((x) => x.id === cycle && x.status === 'received');
  const sal = salaryEvent({
    cycle, pay: s.pay, today, received: rec ? { date: rec.date, amount: rec.amount } : null,
    expected: expectedPayDate(s.pay, s.weekendShift, addMonths(cycle, -1), s.payOverrides).date,
    planned: planTotals(data.groups, data.items, cycle, amountOf).income, startAt: r.start
  });
  const totals = dayTotals(inCycle);
  if (sal) { const t = totals.get(sal.date) ?? { income: 0, expense: 0 }; totals.set(sal.date, { ...t, income: t.income + sal.amount }); }
  const incomeAll = [...totals.values()].reduce((a, t) => a + t.income, 0);
  const spentAll = exp.reduce((a, e) => a + e.myShare, 0);
  const off = offBudgetTotal(exp, funded);
  const overN = parts.filter((p) => p.spent > p.budget).length;
  const linkedAll = new Set(funded.flatMap((i) => i.logCategoryIds));
  const offCats = [...new Set(exp.filter((e) => !linkedAll.has(e.categoryId)).map((e) => e.categoryId))].map(catOf).filter((c): c is NonNullable<typeof c> => !!c);

  const cells = calendarCells(cycle, s.pay, today, r.start);
  const lastWithData = [...totals.keys()].sort().at(-1) ?? r.end;
  const sel = daySel && daySel >= r.start && daySel <= r.end ? daySel : isCur ? (today < r.start ? r.start : today) : lastWithData;
  const dayEntries = data.entries.filter((e) => e.date === sel); // ประวัติวันนั้นแสดงทุกรายการ ไม่ว่านับเข้ารอบไหน
  const dayT0 = dayTotals(dayEntries).get(sel);
  const dayT = sal && sal.date === sel ? { income: (dayT0?.income ?? 0) + sal.amount, expense: dayT0?.expense ?? 0 } : dayT0;
  const salToday = sal && sal.date === sel ? sal : null;
  const canNext = !isCur;
  // เงินเดือนเข้าก่อนกำหนด: ช่วง 7 วันก่อนรอบถัดไป กดเริ่มรอบใหม่ตั้งแต่วันนี้ได้
  const nx = addMonths(cur, 1);
  const nxIncome = planTotals(data.groups, data.items, nx, amountOf).income;
  const canStart = isCur && !notStarted && today >= addDays(cycleRange(nx, s.pay).start, -7) && nxIncome > 0;
  const startNow = async () => {
    const rx = data.receipts.find((x) => x.id === nx && x.status === 'received' && x.amount !== null);
    await startCycleEarly(db, { cycle: nx, date: today, amount: rx?.amount ?? nxIncome, pay: s.pay });
    setStartAsk(false); setCycle(null); setDay(null);
  };
  const fmtCell = formatWhole; // ช่องปฏิทินแคบ: บาทเต็ม

  return (
    <main className="page lgp">
      <div className="lg-head">
        <h1>บันทึก</h1>
        <Link to="/log/spend" aria-label="สรุปรายจ่ายตามหมวด" className="lg-sq"><Icon name="chart" size={20} stroke={2} /></Link>
      </div>
      <Tabs />
      <div className="lg-cyc">
        <div className="t"><b>{thaiMonthLong(cycle)}</b>
          <span className="num"><span className="nw">รอบเงินเดือน {dm(r.start)} – {dm(r.end)}</span>{isCur && <> · <span className="nw">{notStarted ? `เริ่ม ${dm(r.start)}` : daysLeft === 1 ? 'วันสุดท้าย' : `อีก ${daysLeft} วัน`}</span></>}</span></div>
        <button className="lg-sq" aria-label="รอบก่อน" disabled={!!s.startCycle && cycle <= s.startCycle} onClick={() => { setCycle(addMonths(cycle, -1)); setDay(null); }}><Icon name="back" size={20} stroke={2} /></button>
        <button className="lg-sq" aria-label="รอบถัดไป" disabled={!canNext} onClick={() => { setCycle(addMonths(cycle, 1)); setDay(null); }}><Icon name="chevron" size={20} stroke={2} /></button>
      </div>
      {canStart && (startAsk ? (
        <div className="lg-start ask" role="group" aria-label="เริ่มรอบใหม่">
          <span>เงินเดือนเข้าวันนี้ <span className="nw">เริ่มรอบ{thaiMonthLong(nx).split(' ')[0]}ตั้งแต่ {dm(today)}</span> <span className="nw">รายการวันนี้ไปนับในรอบใหม่</span></span>
          <div className="b"><button className="btn btn-ghost" onClick={() => setStartAsk(false)}>ยกเลิก</button><button className="btn btn-pri" onClick={startNow}>เริ่มรอบใหม่</button></div>
        </div>
      ) : (
        <button className="lg-start" onClick={() => setStartAsk(true)}><Icon name="calendar" size={16} stroke={2} />เงินเดือนเข้าแล้ว? <span className="nw">เริ่มรอบ{thaiMonthLong(nx).split(' ')[0]}ตั้งแต่วันนี้</span></button>
      ))}

      <section className="lg-hero" aria-label="งบใช้จ่ายรายวันรอบนี้">
        <h2 className="ttl">งบใช้จ่ายรายวัน</h2>
        {budget > 0 ? (
          <div className="top">
            <span className="l"><span className="k">{remaining < 0 ? 'ใช้เกินงบ' : 'เหลือ'}</span>
              <b className={`v num${remaining < 0 ? ' over' : ''}`} style={{ fontSize: heroFont(baht(Math.abs(remaining))) }}>{baht(Math.abs(remaining))}</b>
              <span className="s num">จากงบ {baht(budget)}</span>
              {(hero.income > 0 || hero.off > 0) && <span className="s num">{hero.income > 0 && <span className="nw">รายรับเพิ่ม +{baht(hero.income)}</span>}{hero.income > 0 && hero.off > 0 && ' · '}{hero.off > 0 && <span className="nw">นอกงบ {baht(hero.off)}</span>}</span>}</span>
            {isCur && <span className="r"><span className="k">ใช้ได้วันละ</span>
              <b className="num">{remaining > 0 ? `~${baht(Math.round(perDay / 100) * 100)}` : '0'}</b>
              <span className="s num">{notStarted ? `${daysLeft} วันในรอบ` : daysLeft === 1 ? 'วันสุดท้าย' : `อีก ${daysLeft} วัน`}</span></span>}
          </div>
        ) : (
          <span style={{ fontSize: 15, lineHeight: 1.55 }}>ยังไม่มีงบ · <span className="nw">เลือกงบให้หมวด</span> <span className="nw">ที่ "แก้หมวด"</span></span>
        )}
        <span className="hn"><Icon name="info" size={18} stroke={2} /><span><span className="nw">งบรายจ่ายผันแปร</span> <span className="nw">+ รายรับที่จด</span> · <span className="nw">หักทุกรายจ่าย รวมนอกงบ</span></span></span>
      </section>

      {(parts.length > 0 || offCats.length > 0) && (
        <section className="lg-budgets" aria-labelledby="lg-bud-h">
          <button className="h" aria-expanded={budOpen} aria-controls="lg-bud-list" onClick={() => setBudOpen(!budOpen)}>
            <h2 id="lg-bud-h">งบแต่ละรายการ</h2>
            <span className="sum num">{parts.length} งบ{overN > 0 ? <> · <b className="over">เกิน {overN}</b></> : null}{off > 0 ? <> · นอกงบ {formatWhole(off)}</> : null}</span>
            <span className="cv" style={{ transform: budOpen ? 'rotate(180deg)' : undefined }}><Icon name="chevDown" size={18} stroke={2} /></span>
          </button>
          {budOpen && <div id="lg-bud-list" className="list-in">
          <span className="hint">จดในหมวดไหน <span className="nw">หักจากงบที่หมวดนั้นเลือกไว้</span></span>
          {parts.map((p) => {
            const left = p.budget - p.spent;
            return (
              <div key={p.item.id} className="bd">
                <div className="r1"><span className="n">{p.name}</span>
                  <span className={`num v${left < 0 ? ' over' : ''}`}>{left < 0 ? `เกิน ${baht(-left)}` : `เหลือ ${baht(left)}`}</span></div>
                <span className="bar" aria-hidden="true"><span className={left < 0 ? 'over' : ''} style={{ width: `${Math.min(100, p.budget ? (p.spent / p.budget) * 100 : 0)}%` }} /></span>
                <div className="r2"><span className="cats">{p.cats.map((id) => catOf(id)).filter(Boolean).map((c) => <span key={c!.id} className="chip" style={catStyle(c)}>{c!.name}</span>)}</span>
                  <span className="num s">{baht(p.spent)} / {baht(p.budget)}</span></div>
              </div>
            );
          })}
          {offCats.length > 0 && (
            <div className="bd off">
              <div className="r1"><span className="n">นอกงบ</span><span className="num v">ใช้ไป {baht(off)}</span></div>
              <span className="bar" aria-hidden="true"><span className="over" style={{ width: '100%' }} /></span>
              <div className="r2"><span className="cats">{offCats.map((c) => <span key={c.id} className="chip" style={catStyle(c)}>{c.name}</span>)}</span></div>
            </div>
          )}
          </div>}
        </section>
      )}

      <h2 className="lg-sumh">สรุปรอบเงินเดือน{isCur ? 'นี้' : ''}</h2>
      <div className="lg-tiles">
        <div><span className="k">เงินเข้า</span><span className="v inc num">+{baht(incomeAll)}</span><span className="s"><span className="nw">เงินเดือน +</span> <span className="nw">รายได้อื่น</span></span></div>
        <div><span className="k">จ่ายไปแล้ว</span><span className="v exp num">{baht(spentAll)}</span><span className="s">ทุกรายการที่จด</span></div>
        <div><span className="k">ใช้นอกงบ<button className="lg-q" aria-label="ใช้นอกงบคืออะไร" aria-expanded={tip} onClick={() => setTip(!tip)}>?</button></span>
          <span className="v num">{baht(off)}</span><span className="s">อยู่ในยอดจ่ายแล้ว</span>
          {tip && <div className="lg-tip" role="tooltip" onClick={() => setTip(false)}>ใช้นอกงบ คือส่วนหนึ่งของ "จ่ายไปแล้ว" ที่จดในหมวดซึ่งยังไม่ได้เลือกงบ เช่น ซื้อของที่ไม่ได้ตั้งงบ หรือจ่ายเกินจากที่วางแผน ไม่รวมรายการที่อยู่ในแผนแล้ว แตะ ? อีกครั้งเพื่อปิด</div>}
        </div>
      </div>

      <section className="lg-cal" aria-label="ปฏิทินรอบนี้">
        <div className="lg-wd">{WD.map((w) => <span key={w}>{w}</span>)}</div>
        <div className="lg-grid">
          {cells.map((c) => {
            const day = Number(c.date.slice(8));
            const label = day === 1 && !c.inCycle ? dm(c.date) : String(day);
            if (!c.inCycle) return <span key={c.date} className="lg-day off"><span className="d num">{label}</span></span>;
            if (c.future) return <span key={c.date} className="lg-day fut"><span className="d num">{label}</span></span>;
            const t = totals.get(c.date);
            return (
              <button key={c.date} className={`lg-day${c.today ? ' today' : ''}`} aria-pressed={c.date === sel} aria-label={dm(c.date)} onClick={() => setDay(c.date)}>
                <span className="d num">{label}</span>
                {t?.income ? <span className="i num">+{fmtCell(t.income)}</span> : null}
                {t?.expense ? <span className="e num">{fmtCell(t.expense)}</span> : null}
              </button>
            );
          })}
        </div>
        <div className="lg-legend">
          <span><span className="num" style={{ color: 'var(--lg-inc)', fontWeight: 600 }}>+</span>รายรับ</span>
          <span><i style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--lg-exp)', display: 'inline-block' }} />รายจ่าย</span>
          <span><i style={{ width: 12, height: 10, borderRadius: 3, background: 'repeating-linear-gradient(135deg, var(--lg-hatch2) 0 2px, transparent 2px 4px)', display: 'inline-block' }} />นอกรอบนี้</span>
        </div>
      </section>

      <section className="lg-dayc" aria-label={`รายการวันที่ ${dm(sel)}`}>
        <div className="h"><h2>{dayFull(weekday(sel))} {dm(sel)}{sel === today ? ' · วันนี้' : ''}</h2>
          <span>{dayT?.income ? <><span className="num" style={{ color: 'var(--lg-inc)' }}>+{baht(dayT.income)}</span>{dayT.expense ? ' · ' : ''}</> : null}{dayT?.expense ? <span className="num">จ่าย {baht(dayT.expense)}</span> : null}</span></div>
        {dayEntries.length === 0 && !salToday ? (
          <div className="lg-empty">ยังไม่มีรายการ{sel === today ? 'วันนี้' : ''}</div>
        ) : (
          <ul>
            {salToday && (
              <li><div className="lg-row">
                <span className="cat-ic" style={catStyle(catOf('i-salary'))}><CatIcon icon="salary" /></span>
                <span className="t"><span>เงินเดือน</span><span>{rec ? 'ยืนยันเงินเข้าแล้ว' : 'ตามแผน (ยังไม่ได้ยืนยัน)'} · รายรับ</span></span>
                <span className="a"><b className="inc num">+{baht(salToday.amount)}</b></span>
              </div></li>
            )}
            {dayEntries.map((e) => <EntryRow key={e.id} e={e} data={data} onOpen={() => setOpen(e)} />)}
          </ul>
        )}
      </section>

      {today < r.start && isCur
        ? <span className="lg-fab off" role="status"><Icon name="calendar" size={20} stroke={2} />เริ่มบันทึกได้ {dm(r.start)}</span>
        : <Link to={`/log/add${sel !== today && daysBetween(sel, today) > 0 ? `?d=${sel}` : ''}`} className="lg-fab" aria-label="บันทึกรายการใหม่"><Icon name="plus" size={22} stroke={2.4} />บันทึก</Link>}
      {open && <EntrySheet entry={open} data={data} onClose={() => setOpen(null)} onEdit={() => nav(`/log/add?id=${open.id}`)} />}
    </main>
  );
}

export function EntryRow({ e, data, onOpen }: { e: LogEntry; data: LogData; onOpen: () => void }) {
  const cat = data.categories.find((c) => c.id === e.categoryId);
  const label = e.type === 'income' ? 'รายรับ' : planLabelOf(e.categoryId, data.items);
  const title = e.note || cat?.name || 'อื่น ๆ';
  const sub = e.note ? cat?.name : e.type === 'income' ? 'รายรับ' : '';
  return (
    <li>
      <button className="lg-row" onClick={onOpen}>
        <span className="cat-ic" style={catStyle(cat)}><CatIcon icon={cat?.icon ?? 'other'} /></span>
        <span className="t"><span>{title}</span>
          <span className="tags">{e.type === 'expense' && <span className={`lg-tag${label ? ' in' : ' out'}`}>{label ? `งบ${label}` : 'นอกงบ'}</span>}{sub && <span>{sub}</span>}</span></span>
        <span className="a"><b className={`num${e.type === 'income' ? ' inc' : ''}`}>{e.type === 'income' ? '+' : ''}{baht(e.type === 'income' ? e.amountPaid : e.myShare)}</b>
          {e.type === 'expense' && e.myShare !== e.amountPaid && <span className="num">จาก {baht(e.amountPaid)}</span>}</span>
      </button>
    </li>
  );
}
