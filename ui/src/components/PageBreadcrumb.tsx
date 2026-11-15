import { type Icon, IconBriefcase2 } from '@tabler/icons-react';
import { Breadcrumb, buttonVariants } from 'erxes-ui';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/layout/paths.ts';

export type Crumb = { label: string; to?: string; icon?: Icon };

/**
 * The page's place, as core's `AppBreadcrumb` draws it: the app's icon and
 * name, then each level as a ghost link; the last one is the page, not a link.
 */
export const PageBreadcrumb = ({ items }: { items: Crumb[] }) => {
  const { t } = useTranslation('sales');

  const crumbs: Crumb[] = [
    { label: t('sales', 'Sales'), to: paths.deals, icon: IconBriefcase2 },
    ...items,
  ];

  return (
    <Breadcrumb>
      <Breadcrumb.List>
        {crumbs.map((crumb, index) => {
          const CrumbIcon = crumb.icon;
          const last = index === crumbs.length - 1;

          const content = (
            <>
              {CrumbIcon && <CrumbIcon />}
              <span className="truncate">{crumb.label}</span>
            </>
          );

          return (
            <Fragment key={`${crumb.label}-${String(index)}`}>
              {index > 0 && <Breadcrumb.Separator />}
              <Breadcrumb.Item>
                {last || !crumb.to ? (
                  <Breadcrumb.Page>{content}</Breadcrumb.Page>
                ) : (
                  <Link to={crumb.to} className={buttonVariants({ variant: 'ghost' })}>
                    {content}
                  </Link>
                )}
              </Breadcrumb.Item>
            </Fragment>
          );
        })}
      </Breadcrumb.List>
    </Breadcrumb>
  );
};
