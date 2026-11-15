import { useTranslation } from 'react-i18next';
import { z } from 'zod';

const digits = (pattern: RegExp, message: string) => z.string().trim().regex(pattern, message);

/**
 * The rules PosAPI holds receipt settings to, worded for the form. The
 * organisation's settings need every one; a stage's leave a field empty to
 * keep the organisation's value.
 */
export const useReceiptRules = () => {
  const { t } = useTranslation('sales');
  const percent = z.number(t('percent-needed', 'A percent')).min(0).max(100);

  const org = {
    companyName: z.string().trim().min(1, t('company-name-needed', 'The company name is needed')),
    merchantTin: digits(/^\d{11,14}$/, t('tin-digits', 'A tax number has 11 to 14 digits')),
    districtCode: digits(/^\d{4}$/, t('district-digits', 'A district code has 4 digits')),
    classificationCode: digits(
      /^\d{7}$/,
      t('classification-digits', 'A classification code has 7 digits'),
    ),
    vatPercent: percent,
    cityTaxPercent: percent,
  };

  return {
    org,
    stage: {
      merchantTin: org.merchantTin.optional(),
      districtCode: org.districtCode.optional(),
      classificationCode: org.classificationCode.optional(),
      vatPercent: percent.optional(),
      cityTaxPercent: percent.optional(),
    },
    url: z.url(t('url-needed', 'A full address, such as http://localhost:7080')),
  };
};
