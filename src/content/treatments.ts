// Treatment pages. Claim rule: the invisa-RED is FDA-cleared ONLY for temporary reduction of
// waist, hip and thigh circumference. Everything else is framed as general red-light research.
export interface Treatment {
  slug: string; name: string; short: string; seoTitle: string; description: string;
  image: 'waist' | 'weight' | 'cellulite' | 'arm' | 'studio';
  lead: string; status: 'cleared' | 'research' | 'support';
  sections: { h: string; p: string[] }[];
  faq: { q: string; a: string }[];
}

export const treatments: Treatment[] = [
  {
    slug: 'body-contouring',
    name: 'Body contouring',
    short: 'Fewer inches at the waist, hips and thighs, with no surgery and no downtime.',
    seoTitle: 'Non-Invasive Body Contouring & Inch Loss in Muleshoe, TX | invisa-RED',
    description: 'FDA-cleared invisa-RED laser body contouring for the waist, hips and thighs in Muleshoe, TX. No needles, no downtime, 20 to 25 minute visits. Free assessment.',
    image: 'waist', status: 'cleared',
    lead: 'This is what the invisa-RED is cleared for: temporarily reducing the measurements of your waist, hips and thighs. It is the core of every plan at the studio.',
    sections: [
      { h: 'What happens to the fat cell', p: [
        'The laser\'s red (680 nm) and near-infrared (980 nm) light passes through the skin to the fat layer underneath. Researchers think the light makes tiny, temporary openings in the fat cell\'s outer layer, so some of what it stores can move out. The cell gets smaller. It isn\'t destroyed, which is why there is no bruising or recovery.',
        'Your body then handles what was released the way it handles any stored fat: it uses some for energy and clears the rest. Drinking water and moving after a session helps.',
      ] },
      { h: 'How we measure it', p: [
        'We tape-measure the same points on your waist, hips and thighs at your assessment and as you go, so you see real numbers on paper, not guesses. Most clients notice clothes fitting differently before the tape shows it.',
      ] },
      { h: 'Who it suits', p: [
        'People who are close to their goal but have areas that won\'t change with diet and exercise, and people starting a bigger change who want visible progress early. It is not a substitute for medical weight-loss care.',
      ] },
    ],
    faq: [
      { q: 'Are the results permanent?', a: 'The clearance is for temporary reduction. Results last longest when you keep up healthy habits, which is why many clients move to a monthly maintenance plan after their first series.' },
      { q: 'How many sessions will I need?', a: 'Most first plans are 12 or 24 sessions, two or three a week. We\'ll recommend a number at your free assessment based on your goal.' },
    ],
  },
  {
    slug: 'weight-loss-support',
    name: 'Weight-loss support',
    short: 'Red laser technology alongside the eating and movement habits that move the scale.',
    seoTitle: 'Red Laser Technology for Weight Loss in Muleshoe, TX | Muleshoe Body Studio',
    description: 'Does red laser technology help with weight loss? What the research shows, what the invisa-RED is cleared for, and how sessions fit a real plan. Muleshoe, TX.',
    image: 'weight', status: 'support',
    lead: 'People ask whether red laser technology helps with weight loss more than anything else about it, so here is the straight answer.',
    sections: [
      { h: 'The honest version', p: [
        'The invisa-RED is not a weight-loss device and isn\'t cleared as one. It is cleared to reduce inches at the waist, hips and thighs. Losing inches and losing weight are related but not the same thing.',
        'In the manufacturer\'s clinical trial, people lost inches without changing how they ate or exercised. The bigger, lasting changes come when sessions go alongside a plan you can stick to.',
      ] },
      { h: 'How sessions help a plan', p: [
        'Seeing your measurements drop early is motivating, and motivation is what most plans run out of first. Sessions are short, so they fit around work, school pickup and chores.',
        'At your assessment we\'ll talk about what you eat, how you move and what has and hasn\'t worked, and build the session plan around that. If your goal needs a doctor\'s care, we\'ll tell you.',
      ] },
    ],
    faq: [
      { q: 'How much weight will I lose?', a: 'We can\'t promise pounds. We measure inches, and we\'ll be straight with you about what to expect at your assessment.' },
    ],
  },
  {
    slug: 'cellulite',
    name: 'Cellulite',
    short: 'Smoother-looking skin on thighs and hips, as part of a contouring plan.',
    seoTitle: 'Cellulite Treatment with Red Laser Technology in Muleshoe, TX | Muleshoe Body Studio',
    description: 'Red laser technology for the look of cellulite on thighs and hips: what the research says, what to expect, and how it fits an invisa-RED plan in Muleshoe, TX.',
    image: 'cellulite', status: 'research',
    lead: 'Cellulite is fat pushing up between bands of connective tissue under the skin. Most women and plenty of men have it, at every size.',
    sections: [
      { h: 'What the research says', p: [
        'Studies on red and near-infrared light for cellulite are promising but still early, and most were done with other devices. We treat it as a welcome side effect of contouring the thighs and hips, not a separate promise.',
        'Where light may help: smaller fat cells push less against the skin, and red and near-infrared light have been linked to collagen production, which supports firmer skin over time.',
      ] },
      { h: 'What we do', p: [
        'Cellulite areas are treated within your body contouring sessions. We photograph the area with your permission at the start so you can compare later in the same light.',
      ] },
    ],
    faq: [
      { q: 'Will my cellulite disappear?', a: 'We don\'t promise that, and you should be wary of anyone who does. Many clients see smoother-looking skin; results vary from person to person.' },
    ],
  },
  {
    slug: 'skin-tightening',
    name: 'Skin & collagen',
    short: 'Firmer-feeling skin as you lose inches, backed by collagen research.',
    seoTitle: 'Red Laser Skin Tightening & Collagen in Muleshoe, TX | Muleshoe Body Studio',
    description: 'How red laser technology supports collagen and firmer-feeling skin on arms, tummy and thighs. What studies show and what to expect. Muleshoe, TX.',
    image: 'arm', status: 'research',
    lead: 'When the body gets smaller, skin needs time to catch up. Collagen is the protein that gives it that spring back.',
    sections: [
      { h: 'Light and collagen', p: [
        'In a controlled study, people treated with red and near-infrared light had better skin feel and higher collagen density measured by ultrasound than people who weren\'t treated. Skin cells called fibroblasts make collagen, and red and near-infrared light appear to give them more energy to do it.',
        'Those studies used other light devices, mostly on the face. We describe this as a likely benefit, not a cleared use of the invisa-RED.',
      ] },
      { h: 'Where clients notice it', p: [
        'Upper arms, the tummy after weight loss, and the inner thighs. Changes in skin are slower than changes in inches, often weeks rather than days.',
      ] },
    ],
    faq: [
      { q: 'Is this the same as a facial?', a: 'No. We focus on the body. If you want a face-focused treatment, ask at your assessment and we\'ll point you in the right direction.' },
    ],
  },
  {
    slug: 'aesthetics',
    name: 'Aesthetic sessions',
    short: 'Shorter, targeted sessions for arms, back, legs and smaller areas.',
    seoTitle: 'Aesthetic Red Laser Sessions in Muleshoe, TX | Muleshoe Body Studio',
    description: 'Targeted invisa-RED aesthetic sessions for arms, back, legs and smaller areas in Muleshoe, TX. Single sessions $60. Book a free assessment.',
    image: 'studio', status: 'support',
    lead: 'Not everyone needs a full plan. Aesthetic sessions treat one or two areas you care about, using part of the machine.',
    sections: [
      { h: 'How they work', p: [
        'The invisa-RED has 12 flexible panels. An aesthetic session uses only the ones over your target area, such as the back of the arms, the bra line or the legs, so a second client can be treated at the same time.',
        'Single sessions are $60. If you\'re coming regularly, a plan or monthly maintenance costs less per visit.',
      ] },
    ],
    faq: [
      { q: 'Can I add an aesthetic area to my plan?', a: 'Usually, yes. Ask Mindy at your visit.' },
    ],
  },
];

export const findTreatment = (slug: string) => treatments.find((t) => t.slug === slug);
