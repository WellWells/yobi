import React, { useMemo } from 'react';
import { Box, Table, Text } from '@mantine/core';
import type { InvoicePeriod } from '../../../../shared/widgets/invoice';
import { prizeRows, tailRuleParts, type InvoiceLabels, type PrizeRow } from '../../../../shared/widgets/invoiceLabels';
import styles from './invoice.module.css';

const Winning: React.FC<{ number: string; split: boolean }> = ({ number, split }) => (
  <Text component="span" className={styles.number}>
    {split ? number.slice(0, -3) : number}
    {split && <Box component="span" className={styles.tail}>{number.slice(-3)}</Box>}
  </Text>
);

const Rule: React.FC<{ row: PrizeRow; labels: InvoiceLabels }> = ({ row, labels }) => {
  const [before, digits, after] = tailRuleParts(row.tail, labels);
  return <>{before}{row.id === 'sixth' ? <Box component="span" className={styles.tail}>{digits}</Box> : digits}{after}</>;
};

export const InvoiceTable = React.memo<{ period: InvoicePeriod; name: string; labels: InvoiceLabels }>(({ period, name, labels }) => {
  const rows = useMemo(() => prizeRows(period, labels), [period, labels]);
  return (
    <Table aria-label={`${labels.title} ${name}`} className={styles.table} horizontalSpacing={0} verticalSpacing={6} fz="var(--font-size-sm)">
      <Table.Tbody>
        {rows.map((row) => (
          <Table.Tr key={row.id}>
            <Table.Th scope="row" className={styles.prize}>{row.name}</Table.Th>
            <Table.Td>
              {row.numbers.length > 0
                ? <Box className={styles.drawn}>{row.numbers.map((number) => <Winning key={number} number={number} split={row.id === 'first'} />)}</Box>
                : <Rule row={row} labels={labels} />}
            </Table.Td>
            <Table.Td className={styles.amount}>{row.amount}</Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
});
InvoiceTable.displayName = 'InvoiceTable';
