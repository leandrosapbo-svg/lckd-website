// The staff training guide (lckd.qa/admin/guide): the lessons and their quizzes.
//
// This file stays on the server. The page only ever receives the questions and the choices, never which one is
// right (routes/guide.js marks the answers).
//
// A lesson = { id, title, blocks, quiz }. Never change the id of a lesson people have already passed: their pass is
// filed under it. A new id means everyone has that lesson to do again.
// Blocks: { p }, { h }, { list: [...] }, { pic: 'name', alt }, { tip }. In the text, **two stars** make words bold.
// Pictures are admin/guide/img/<name>.png (made-up students only), served only to signed-in staff.
// A question = { q, a: [choices], right: number of the right choice, starting at 0 }. The page shuffles the choices.

export const LESSONS = [
  {
    id: 'start',
    title: 'Sign in and find your way around',
    blocks: [
      { p: '**LCKD CRM** is where you see who is coming to class and what to talk to them about. Its address is **lckd.qa/admin**.' },
      { list: [
        'Tap **Sign in with Google** and use the Google account the owner added for you.',
        'You stay signed in for 14 days.',
        'On a shared phone or tablet, sign out before you leave: tap your initial at the top right, then **Sign out**.',
      ] },
      { pic: 'top', alt: 'The top of the CRM: the title with the number of bookings, the buttons, the search box and the date arrows.' },
      { h: 'What is at the top' },
      { list: [
        'The number beside LCKD CRM is the bookings on the day you are looking at.',
        '**Updated 14:32** is when the bookings were last copied from G8TS. If it turns amber, the numbers are old: check G8TS and tell the owner.',
        '**Gift**: someone on that day is celebrating. It only shows when there is someone.',
        '**Dumbbell**: LCKD Track, the training log members use.',
        '**Round arrow**: refresh. **Your initial**: your account.',
        'Use the arrows to change day, tap the date to pick one, and **Back to today** to return.',
      ] },
      { tip: 'The CRM only **shows** bookings. To book, move or cancel a class, use **G8TS**.' },
    ],
    quiz: [
      { q: '“Updated 14:32” under the title tells you…', a: ['The time you signed in', 'When the bookings were last copied from G8TS', 'When the next class starts'], right: 1 },
      { q: 'A student asks you to move their booking to another class. Where do you do it?', a: ['In G8TS', 'In LCKD CRM', 'In LCKD Track'], right: 0 },
      { q: 'You are using a shared tablet and you are leaving. What do you do?', a: ['Close the screen and walk away', 'Delete the bookmark', 'Sign out from your account button'], right: 2 },
    ],
  },
  {
    id: 'day',
    title: 'The day and the class cards',
    blocks: [
      { p: 'Each card is one class. The big number on the right is how many are booked, out of 50.' },
      { pic: 'day', alt: 'A class card with the time, the coach, the three zones, the booking types and the two buttons.' },
      { list: [
        '**Now**, **Next**, **Done** and **Full** tell you where the class stands.',
        '**Coach** shows who is teaching it.',
        '**Strength** (14 places), **Cardio** (14) and **Hybrid** (22) show how full each zone is.',
        'The row below shows how they booked: **Trial** (free trial), **Walk-in**, **Member**, **Pack** (class pack) and **G8TS** (paid in the G8TS app).',
      ] },
      { h: 'The two buttons' },
      { list: [
        '**Class details**: how many women and men, and how they booked.',
        '**Students**: every name and spot number. The small number on the button is how many students you still need to talk to.',
      ] },
    ],
    quiz: [
      { q: 'The small number on the Students button is…', a: ['The number of students booked', 'Students you still need to talk to', 'The number of no-shows'], right: 1 },
      { q: 'A card says Hybrid 22/22. What does it mean?', a: ['22 students are on a waiting list', 'The class has 22 minutes left', 'The Hybrid zone is full'], right: 2 },
      { q: 'You want to see each student’s name and spot number. Which button do you tap?', a: ['Students', 'Class details', 'The gift'], right: 0 },
    ],
  },
  {
    id: 'talk',
    title: 'The students list and “Talk to these”',
    blocks: [
      { p: 'Open **Students** before each class. The box at the top, **Talk to these**, tells you who to speak to and why.' },
      { pic: 'students', alt: 'The Talk to these box with three students and the reason for each, above the class list.' },
      { list: [
        '**Trial ends** today or in a few days: talk about a membership.',
        '**Injury note**: ask how it is.',
        '**Follow up**: check in on it.',
        '**First class ever**: welcome them and ask their goal.',
        '**Back after** many days: tell them it is good to see them.',
        '**10th, 25th, 50th class**: celebrate it.',
        '**Birthday**: wish them a happy birthday.',
      ] },
      { p: 'Tap the circle **only after you have really spoken to them**. It saves your name. Only you or the owner can undo it.' },
      { h: 'In the list below' },
      { pic: 'list', alt: 'The class list: a teal milestone line, a note bubble, a trial line and an amber first class line.' },
      { list: [
        'An **amber** line means first class ever.',
        'A **teal** line means a birthday or a milestone class.',
        'The **speech bubble** with a number means there are coach notes. It is amber when one is about an injury.',
        'The **i** button opens the student’s page.',
      ] },
    ],
    quiz: [
      { q: 'When do you tick someone on “Talk to these”?', a: ['Before class, as a reminder to yourself', 'As soon as they book', 'After you have really spoken to them'], right: 2 },
      { q: 'A student’s line is amber and says “First class ever”. What do you do?', a: ['Welcome them and ask their goal', 'Ask them to pay again', 'Nothing special'], right: 0 },
      { q: 'A student shows “Trial ends today”. What is the right thing to do?', a: ['Cancel their next booking', 'Talk with them about a membership', 'Wait until they ask you'], right: 1 },
      { q: 'A teal line in the list means…', a: ['They are late', 'They did not show up', 'A birthday or a milestone class'], right: 2 },
    ],
  },
  {
    id: 'student',
    title: 'A student’s page',
    blocks: [
      { p: 'Open it with the **i** button in a class list, or type a name or phone number in the **search box** at the top, even if they are not booked today.' },
      { pic: 'student', alt: 'A student page: plan, last chat, coach notes, LCKD Track and their classes.' },
      { list: [
        'At the top: gender, their plan and when it ends, and **Last chat**.',
        'The green **WhatsApp** button writes a message about their booking. WhatsApp opens, you read it, and **you press send**. On their birthday it writes birthday wishes.',
        'Below: coach notes, LCKD Track, classes attended, usual time, favorite zone, achievements and recent classes.',
        '**History not loaded yet** means their G8TS profile has not been read yet. Check again in a few minutes.',
      ] },
      { tip: 'Phone numbers and student details are **private**. Use them only for LCKD work. Do not screenshot or share them.' },
    ],
    quiz: [
      { q: 'What happens when you tap the WhatsApp button?', a: ['A message is sent by itself', 'WhatsApp opens with a message written, and you check it and press send', 'It calls the student'], right: 1 },
      { q: 'A student is not booked today. How do you open their page?', a: ['Search their name or phone number at the top', 'Wait until they book a class', 'You cannot'], right: 0 },
      { q: 'What may you do with a student’s phone number?', a: ['Save it for your own use', 'Share it with a member who asks for it', 'Use it only for LCKD work'], right: 2 },
    ],
  },
  {
    id: 'notes',
    title: 'Coach notes',
    blocks: [
      { p: 'Notes are how the team remembers a student. Open the student, tap **Coach notes**, then **+ Add note**. Pick one category, write, and save.' },
      { pic: 'notes', alt: 'Coach notes about a student, with categories and the Add note button.' },
      { list: [
        '**Injury or health**: “Left knee sore, no jumping this week.”',
        '**Goal**: “Wants a first pull-up.”',
        '**Progress**: “Deadlift form is much better.”',
        '**Follow up**: “Ask how the race went.”',
        '**Membership**: “Asked about the 3 month price.”',
        '**General**: anything else.',
      ] },
      { list: [
        'Every coach sees your note. Students do **not** see notes in their app.',
        'The newest **Injury** and **Follow up** notes show on “Talk to these” each time the student is booked.',
        'You can edit or delete your own notes. The owner can change any note.',
      ] },
      { tip: 'Write facts, and write them kindly, as if the student could read them.' },
    ],
    quiz: [
      { q: 'A student says their shoulder hurts. Which category do you pick?', a: ['General', 'Injury or health', 'Progress'], right: 1 },
      { q: 'Who can see the note you write?', a: ['Only you', 'The student, in their app', 'All coaches, but not the student in their app'], right: 2 },
      { q: 'Which notes come up on “Talk to these”?', a: ['Injury or health, and Follow up', 'Only Membership notes', 'None of them'], right: 0 },
    ],
  },
  {
    id: 'track',
    title: 'LCKD Track: the coach side',
    blocks: [
      { p: 'Members log their lifts at **lckd.qa/you**. The **dumbbell** at the top of the CRM opens the coach side.' },
      { pic: 'track', alt: 'The LCKD Track coach page with a sign-in request waiting and the programmes.' },
      { h: 'Sign-in requests' },
      { list: [
        'A member whose email does not match G8TS types their PIN and name. A coach approves it.',
        'Only the people the owner has chosen can see and approve requests.',
        'Approve **only** when the name they typed matches the member behind the PIN, ideally someone you know. If it does not, tap **Reject** and speak to them at the studio.',
      ] },
      { h: 'On a student’s page' },
      { list: [
        'The **LCKD Track** box shows if they signed up and what they logged.',
        '**Add body scan**: type in the numbers from their InBody printout.',
      ] },
      { tip: '**Programmes** is the 6 week plan members follow. Changing the live one changes what members see, so only do it if that is your job.' },
    ],
    quiz: [
      { q: 'A request shows the name “Sara”, but the PIN belongs to “Maryam Haddad”. What do you do?', a: ['Approve it, it is probably a nickname', 'Reject it and ask her at the studio', 'Change the name yourself'], right: 1 },
      { q: 'Where do you type in a member’s InBody result?', a: ['On the student’s page, in LCKD Track: Add body scan', 'In a coach note', 'In G8TS'], right: 0 },
      { q: 'Who can approve sign-in requests?', a: ['Anyone who has the link', 'Any member', 'The people the owner has chosen'], right: 2 },
    ],
  },
  {
    id: 'app',
    title: 'Helping a member with LCKD Track',
    blocks: [
      { p: '**lckd.qa/you** is free for members. They log what they lift and see their classes and badges. It is **not** the booking app.' },
      { pic: 'app', alt: 'The members’ training log on a phone, with the tabs Train, Progress, This week and Body.' },
      { h: 'Signing in' },
      { list: [
        'They tap **Continue with Google**, or **Email me a code** and type the 6 digits.',
        'If their email matches G8TS, it asks **Is this you?** and they tap **Yes, that is me**.',
        'If not, they type their **G8TS PIN** and name and tap **Send to the coaches**. A coach approves it.',
        'The PIN is in the LCKD booking app: tap **Profile**, and it is under their name.',
        'Google sign-in does not work inside Instagram. They open the page in Safari or Chrome, or use the email code.',
      ] },
      { h: 'The tabs' },
      { list: [
        '**Train**: pick a category, tap an exercise, type what they did. The **6 week plan** is there too.',
        '**Progress**: their results over time and their badges.',
        '**This week**: their goal and the classes from Sunday to Saturday.',
        '**Body**: InBody results. They can add a photo of the printout.',
      ] },
    ],
    quiz: [
      { q: 'A member’s email does not match their G8TS account. What happens?', a: ['They cannot use LCKD Track', 'They make a second G8TS account', 'They type their PIN and name, and a coach approves'], right: 2 },
      { q: 'Where does a member find their PIN?', a: ['In the LCKD booking app: Profile, under their name', 'On their InBody printout', 'From another member'], right: 0 },
      { q: 'They opened the link inside Instagram and Google sign-in fails. What do you tell them?', a: ['Delete Instagram', 'Open the page in Safari or Chrome, or use the email code', 'Try again next week'], right: 1 },
      { q: 'Where does a member see their badges?', a: ['Body', 'This week', 'Progress'], right: 2 },
    ],
  },
  {
    id: 'links',
    title: 'Which link to send',
    blocks: [
      { p: 'Send the link instead of typing the answer. The page is always up to date.' },
      { list: [
        '**lckd.qa/get**: download the booking app.',
        '**lckd.qa/schedule**: class times.',
        '**lckd.qa/prices**: memberships and class packs.',
        '**lckd.qa/parq-7k3q9x**: health profile, **before** their first class.',
        '**lckd.qa/survey**: feedback, **after** their first class.',
        '**lckd.qa/you**: log lifts and see progress.',
        '**lckd.qa/terms**: terms and conditions.',
        '**lckd.qa/links**: the main links on one page.',
      ] },
    ],
    quiz: [
      { q: 'Someone asks what a membership costs. What do you send?', a: ['lckd.qa/you', 'lckd.qa/prices', 'lckd.qa/survey'], right: 1 },
      { q: 'A new person has their first class next week. Which page do you send before it?', a: ['The health profile, lckd.qa/parq-7k3q9x', 'The feedback page, lckd.qa/survey', 'Only the terms'], right: 0 },
      { q: 'A member wants to book classes. Which link gets them the booking app?', a: ['lckd.qa/you', 'lckd.qa/admin', 'lckd.qa/get'], right: 2 },
    ],
  },
];

// Only part of the training once the owner has switched the loyalty card on for coaches.
export const LOYALTY_LESSON = {
  id: 'loyalty',
  title: 'The loyalty card',
  blocks: [
    { p: 'Find it under your account button, **Loyalty card**, and on each student’s page. Members do not see it.' },
    { h: 'How it counts' },
    { list: [
      'Only memberships and class packs **paid in full** count. A plan with a discount, or a free one, does not. Founding plans do count.',
      '**Paid months**: 3 give 1 week free, 6 give 2 weeks free, 10 give 3 weeks free.',
      '**10 class packs**: 3 give 5 free classes, 6 give 10.',
      '**20 class packs**: 3 give 8 free classes, 6 give 12.',
    ] },
    { h: 'What you do' },
    { list: [
      '**Rewards to hand out**: tap **Given** only once they have it. Free weeks or classes must **also be added for them in G8TS**.',
      '**We saved your spot**: people who stopped coming. Read the message, then **Send on WhatsApp**.',
    ] },
  ],
  quiz: [
    { q: 'When do you tap “Given”?', a: ['As soon as the reward appears', 'Only once they have the reward', 'At the end of the month'], right: 1 },
    { q: 'You give a member free classes and mark them as given. What else must happen?', a: ['The classes are added for them in G8TS', 'Nothing', 'They must pay a fee'], right: 0 },
    { q: 'Does a discounted plan count on the loyalty card?', a: ['Yes, always', 'Only for packs', 'No'], right: 2 },
  ],
};

export const lessonsFor = (loyaltyLive) => (loyaltyLive ? [...LESSONS, LOYALTY_LESSON] : LESSONS);

// The lesson as the page may see it: no right answers.
export const publicLesson = (l) => ({ id: l.id, title: l.title, blocks: l.blocks, quiz: l.quiz.map((x) => ({ q: x.q, a: x.a })) });

// -> { passed, wrong: [question numbers] }, or null when the answers do not fit the quiz
export function mark(lesson, answers) {
  if (!Array.isArray(answers) || answers.length !== lesson.quiz.length) return null;
  const wrong = [];
  for (let i = 0; i < lesson.quiz.length; i++) {
    const n = answers[i];
    if (!Number.isInteger(n) || n < 0 || n >= lesson.quiz[i].a.length) return null;
    if (n !== lesson.quiz[i].right) wrong.push(i);
  }
  return { passed: !wrong.length, wrong };
}
