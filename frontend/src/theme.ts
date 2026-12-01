import type { ThemeConfig } from 'antd';

// AntD 只能接收具体颜色，这里的值要和 App.css 顶部的变量保持一致。
export const theme: ThemeConfig = {
  token: {
    colorPrimary: '#1f7a4d',
    colorLink: '#1f7a4d',
    colorInfo: '#2b5fb8',
    colorSuccess: '#1f7a4d',
    colorWarning: '#b45309',
    colorError: '#b42318',
    colorText: '#17201b',
    colorTextSecondary: '#5b665f',
    colorTextDescription: '#5b665f',
    colorTextPlaceholder: '#68736c',
    colorBgLayout: '#f7f9f7',
    colorBorder: '#cbd4cd',
    colorBorderSecondary: '#e4e9e4',
    borderRadius: 9,
    borderRadiusSM: 6,
    borderRadiusLG: 12,
    controlHeight: 36,
    motionDurationMid: '0.15s',
    motionDurationSlow: '0.18s',
    boxShadow: '0 0 0 1px rgb(23 32 27 / .06), 0 24px 64px rgb(23 32 27 / .18)',
    fontFamily:
      'Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif',
  },
  components: {
    Button: { primaryShadow: 'none', defaultShadow: 'none', dangerShadow: 'none', fontWeight: 500 },
    Card: { headerFontSize: 14, headerHeight: 48 },
    Table: {
      headerBg: '#f3f6f3',
      headerColor: '#5b665f',
      headerSplitColor: 'transparent',
      rowHoverBg: '#f8faf8',
      cellPaddingBlock: 12,
    },
    Tabs: { horizontalItemGutter: 24 },
    Segmented: { trackBg: '#edf1ed', itemSelectedBg: '#ffffff', itemColor: '#5b665f' },
  },
};
