import { type Icon, IconBriefcase2 } from '@tabler/icons-react';
import { Breadcrumb, buttonVariants } from 'erxes-ui';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { paths } from '~/layout/paths.ts';

/** A level of the page's place; without `to` it links to this page, as core's last crumb does. */
export type Crumb = { label: string; to?: string; icon?: Icon };

/**
 * The page's place, as core's `AppBreadcrumb` draws it: the app's icon and
 * name, then each level, every one a ghost link; the last one is the page.
 */
export const PageBreadcrumb = ({ items }: { items: Crumb[] }) => {
  const { t } = useTranslation('sales');
  const { pathname } = useLocation();

  const crumbs: Crumb[] = [
    { label: t('sales', 'Sales'), to: paths.deals, icon: IconBriefcase2 },
    ...items,
  ];

  return (
    <Breadcrumb>
      <Breadcrumb.List>
        {crumbs.map((crumb, index) => {
          const CrumbIcon = crumb.icon;

          const link = (
            <Link to={crumb.to ?? pathname} className={buttonVariants({ variant: 'ghost' })}>
              {CrumbIcon && <CrumbIcon />}
              {crumb.label}
            </Link>
          );

          return (
            <Fragment key={`${crumb.to ?? pathname}:${crumb.label}`}>
              {index > 0 && <Breadcrumb.Separator />}
              <Breadcrumb.Item>
                {index === crumbs.length - 1 ? <Breadcrumb.Page>{link}</Breadcrumb.Page> : link}
              </Breadcrumb.Item>
            </Fragment>
          );
        })}
      </Breadcrumb.List>
    </Breadcrumb>
  );
};
