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
    'Voucher given': 'Ваучер олгосон',
    'Voucher used': 'Ваучер ашигласан',
    'Voucher returned': 'Ваучер буцаагдсан',
    'Voucher cancelled': 'Ваучер цуцалсан',
    'Points payment refused': 'Оноогоор төлөхийг татгалзсан',
    'Give a voucher': 'Ваучер олгох',
    'One voucher of a campaign to the run’s customer or company, within its limit':
      'Аяны нэг ваучерыг харилцагч эсвэл байгууллагад аяны хязгаарын дотор олгоно',
    Voucher: 'Ваучер',
    'Voucher campaign': 'Ваучерын аян',
    'Works for': 'Хүчинтэй хугацаа',
    'From when it is given; leave it empty for the campaign’s own term':
      'Олгогдсон мөчөөс тоолно. Хоосон бол аяны хугацаа үйлчилнэ.',
    Unit: 'Нэгж',
    Days: 'Өдөр',
    Weeks: 'Долоо хоног',
    Months: 'Сар',
    'Days when left empty': 'Хоосон бол өдрөөр',
    'Works until': 'Хүчинтэй дуусах огноо',
    'Why nothing was given': 'Олгоогүй шалтгаан',
  },
} satisfies PluginTranslations;
