ALTER TABLE `order_items` ADD `discounts` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
UPDATE `order_items` SET `discounts` = CASE
  WHEN (`plan_discount` > 0 OR `plan_names` <> '[]') AND `discount` > `plan_discount` THEN json_array(
    json_object(
      'kind', 'pricing',
      'percent', CASE WHEN round(`quantity` * `unit_price`) > 0 THEN `plan_discount` * 100.0 / round(`quantity` * `unit_price`) ELSE 0 END,
      'title', (SELECT group_concat(`value`, ' + ') FROM json_each(`order_items`.`plan_names`))
    ),
    json_object(
      'kind', 'direct',
      'percent', CASE WHEN round(`quantity` * `unit_price`) > 0 THEN (`discount` - `plan_discount`) * 100.0 / round(`quantity` * `unit_price`) ELSE 0 END,
      'title', NULL
    )
  )
  WHEN `plan_discount` > 0 OR `plan_names` <> '[]' THEN json_array(
    json_object(
      'kind', 'pricing',
      'percent', CASE WHEN round(`quantity` * `unit_price`) > 0 THEN `plan_discount` * 100.0 / round(`quantity` * `unit_price`) ELSE 0 END,
      'title', (SELECT group_concat(`value`, ' + ') FROM json_each(`order_items`.`plan_names`))
    )
  )
  WHEN `discount` > 0 THEN json_array(
    json_object(
      'kind', 'direct',
      'percent', CASE WHEN round(`quantity` * `unit_price`) > 0 THEN `discount` * 100.0 / round(`quantity` * `unit_price`) ELSE 0 END,
      'title', NULL
    )
  )
  ELSE '[]'
END;
