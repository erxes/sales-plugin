import type { PluginTranslations } from '@erxes/core-contract';

/**
 * The manifest's words core shows (its title, the timelines' and activity types' labels) in
 * Mongolian, keyed by the English. The UI's `./config` brings its own words.
 */
export const TRANSLATIONS = {
  mn: {
    Sales: 'Борлуулалт',
    Deal: 'Хэлцэл',
    'POS order': 'POS захиалга',
    'Cash-up': 'Хаалт',
    'Deal created': 'Хэлцэл үүссэн',
    'Deal changed': 'Хэлцэл өөрчлөгдсөн',
    'Deal moved': 'Хэлцэл шилжсэн',
    'Deal won': 'Хэлцэл амжилттай',
    'Deal lost': 'Хэлцэл алдсан',
    Assigned: 'Хариуцагч оноосон',
    Unassigned: 'Хариуцагч хассан',
    Linked: 'Холбосон',
    Unlinked: 'Холбоос салгасан',
    Products: 'Бүтээгдэхүүн',
    Checklist: 'Шалгах жагсаалт',
    'Deal archived': 'Хэлцэл архивлагдсан',
    'Deal restored': 'Хэлцэл сэргээгдсэн',
    'Deal copied': 'Хэлцэл хуулагдсан',
    'POS order taken': 'POS захиалга авсан',
    'POS order paid': 'POS захиалга төлөгдсөн',
    'POS order returned': 'POS захиалга буцаагдсан',
    'Payments changed': 'Төлбөр өөрчлөгдсөн',
    'Cash-up sent': 'Хаалт илгээгдсэн',
    'Cash-up confirmed': 'Хаалт баталгаажсан',
    'eBarimt issued': 'eBarimt баримт гарсан',
    'eBarimt returned': 'eBarimt баримт буцаагдсан',
    'Loyalty account': 'Лоялти данс',
    'Points added': 'Оноо нэмэгдсэн',
    'Points spent': 'Оноо зарцуулсан',
    'Points refunded': 'Оноо буцаагдсан',
    'Points expired': 'Оноо хугацаа дууссан',
    'Balance reset': 'Үлдэгдэл тэглэгдсэн',
    'Tier changed': 'Зэрэглэл өөрчлөгдсөн',
    'Tier reset': 'Зэрэглэл шинэчлэгдсэн',
    'Account frozen': 'Данс царцаасан',
    'Account unfrozen': 'Данс царцаалт цуцалсан',
  },
} satisfies PluginTranslations;
