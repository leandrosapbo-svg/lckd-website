// People who must NEVER be printed or shown for a class (team bookings made to fill classes).
// KEEP THIS LIST THE SAME AS "hide" in lckd-tv-highlights/config.json (the studio TV program reads that file).
//   { name, pid }  hides that one account only (other members with the same first name still show);
//                  a booking with that name and no id is hidden too, to be safe
//   { name }       hides everybody with that first name
export const HIDE = [
  { name: 'Allan', pid: '_XQckysL7PyfEymZ' },
  { name: 'Laura', pid: '9QKQX_PtJOPvCPb3' },
  { name: 'Matheus', pid: 'jkrIU0z-I09RkNE6' },
  { name: 'Leandro' },
  { name: 'Veronica' },
  { name: 'Jaque' },
  { name: 'Jaqueline' },
  { name: 'Jacqueline' },
  { name: 'Flor' },
  { name: 'Florencia' },
];

const plain = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

// student = { name (first name), pid }
export function isHidden(student, list = HIDE) {
  return list.some((h) => {
    if (h.pid && student.pid) return student.pid === h.pid;
    return !!h.name && plain(student.name) === plain(h.name);
  });
}
