import { describe, expect, it } from 'vite-plus/test';
import { htmlText, readImport, textHtml, toCsv } from '@/deals/dealsCsv.ts';
import { formatSpent, parseSpent } from '@/deals/record/TimeRows.tsx';

const members = new Map([
  ['bold@example.com', 'u1'],
  ['saraa', 'u2'],
]);

describe('readImport', () => {
  it('reads the columns an export writes', () => {
    const { rows, skipped } = readImport(
      toCsv([
        {
          Name: 'Office chairs',
          Stage: 'Offer',
          Priority: 'High',
          'Start date': '2026-11-01',
          'Close date': '2026-11-20',
          Assignees: 'Bold@example.com, Saraa, nobody',
          Labels: 'Hot; B2B',
          Customer: 'Dorj',
          'Customer email': 'dorj@example.com',
          'Customer phone': '99112233',
        },
      ]),
      members,
    );

    expect(skipped).toEqual([]);
    expect(rows).toEqual([
      {
        line: 2,
        name: 'Office chairs',
        stageName: 'Offer',
        description: undefined,
        priority: 'high',
        startDate: new Date('2026-11-01'),
        closeDate: new Date('2026-11-20'),
        assignedUserIds: ['u1', 'u2'],
        labelNames: ['Hot', 'B2B'],
        customerEmail: 'dorj@example.com',
        customerPhone: '99112233',
        customerName: 'Dorj',
      },
    ]);
  });

  it('reads Mongolian headers and drops values it cannot use', () => {
    const { rows } = readImport(
      'Нэр,Зэрэглэл,Эхлэх огноо,И-мэйл\nТавилга,urgent-ish,someday,not-an-email\n',
      members,
    );

    expect(rows[0]).toMatchObject({
      name: 'Тавилга',
      priority: undefined,
      startDate: undefined,
      customerEmail: undefined,
    });
  });

  it('skips rows without a name, by their line in the file', () => {
    const { rows, skipped } = readImport('Name,Stage\n,Offer\nChairs,Lead\n', members);

    expect(rows.map((row) => row.name)).toEqual(['Chairs']);
    expect(skipped).toEqual([{ line: 2, message: 'No name' }]);
  });
});

describe('time spent', () => {
  it('formats seconds as hours, minutes and seconds', () => {
    expect(formatSpent(0)).toBe('0:00:00');
    expect(formatSpent(3912)).toBe('1:05:12');
  });

  it('parses h:mm or minutes', () => {
    expect(parseSpent('1:30')).toBe(5400);
    expect(parseSpent(' 90 ')).toBe(5400);
    expect(parseSpent('1h')).toBeNull();
    expect(parseSpent('')).toBeNull();
  });
});

describe('descriptions', () => {
  it('exports the editor HTML as its text, a line per paragraph', () => {
    expect(
      htmlText(
        '<p>Call &amp; send <strong>offer</strong></p><ul><li>chairs</li><li>desks&nbsp;&#8470;2</li></ul>',
      ),
    ).toBe('Call & send offer\nchairs\ndesks №2');
  });

  it('imports text as paragraphs, escaped', () => {
    expect(textHtml('a < b\n\nsecond')).toBe('<p>a &lt; b</p><p></p><p>second</p>');
    expect(textHtml(undefined)).toBeUndefined();
  });

  it('guards cells that read as formulas and restores them on import', () => {
    const csv = toCsv([{ Name: '=HYPERLINK("x")', Description: '- first point' }]);

    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(readImport(csv, members).rows[0]).toMatchObject({
      name: '=HYPERLINK("x")',
      description: '<p>- first point</p>',
    });
  });
});
