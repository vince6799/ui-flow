/**
 * DataTable（Tier 2）—— AntD Table 的隔离封装。
 * 登记：packages/ui/tiers.json#data-table，批准人 human:vince_ding。
 * 业务侧只从 @ui-flow/ui 导入，不得感知 antd。
 */

import { Table } from "antd";
import type { TableProps } from "antd";
import { AntdAdapter } from "../provider";

export type { TableProps as AntdTableProps };

export interface DataTableProps<Row extends object = Record<string, unknown>> {
  columns: TableProps<Row>["columns"];
  rows: readonly Row[];
  loading?: boolean;
  emptyText?: string;
  /** 虚拟滚动高度（px）；设置后启用虚拟滚动，这是引入 Tier 2 的原因 */
  virtualHeight?: number;
  rowKey?: TableProps<Row>["rowKey"];
  "data-testid"?: string;
}

export function DataTable<Row extends object>({
  columns,
  rows,
  loading = false,
  emptyText = "暂无数据",
  virtualHeight,
  rowKey,
  "data-testid": testid = "uiflow-data-table",
}: DataTableProps<Row>) {
  return (
    <AntdAdapter>
      <Table<Row>
        columns={columns}
        dataSource={[...rows]}
        loading={loading}
        rowKey={rowKey}
        locale={{ emptyText }}
        virtual={virtualHeight ? { list: { height: virtualHeight } } : false}
        data-testid={testid}
        pagination={false}
        size="middle"
      />
    </AntdAdapter>
  );
}
