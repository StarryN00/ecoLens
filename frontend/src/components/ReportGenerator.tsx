import React, { useState } from 'react';
import { Button, Modal, message } from 'antd';
import Icon from './Icon';
import { downloadTaskReportDocx } from '../services/api';
import { SEVERITY_TEXT } from './task/taskUtils';
import { parseServerTime } from '../utils/time';

interface Nest {
  id: string;
  nest_code: string;
  latitude: number;
  longitude: number;
  severity: string;
  confidence: number;
  detection_count: number;
}

interface ReportData {
  task_id: string;
  task_name: string;
  area_name: string;
  operator: string;
  region_path?: string;
  plot_area_mu?: number | null;
  forestry_sub_compartment?: string | null;
  created_at: string;
  completed_at?: string;
  total_images: number;
  processed_images: number;
  nests: Nest[];
}

interface ReportGeneratorProps {
  data: ReportData;
  primary?: boolean;
  // 虫巢数据没有取全时不能导出，否则报告会少内容
  disabled?: boolean;
}

// 没有分级时写“未分级”，不能当成轻度
const severityText = (severity?: string | null) => SEVERITY_TEXT[severity ?? ''] ?? '未分级';

const ReportGenerator: React.FC<ReportGeneratorProps> = ({ data, primary = true, disabled = false }) => {
  const [modalVisible, setModalVisible] = useState(false);
  const [wordLoading, setWordLoading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);

  const exportPDF = async () => {
    setPdfLoading(true);
    try {
      const { jsPDF } = await import('jspdf');
      await import('jspdf-autotable');
      const doc = new jsPDF();
      const response = await fetch(`${import.meta.env.BASE_URL}fonts/NotoSansSC-Regular.ttf`);
      if (!response.ok) throw new Error('中文字体加载失败');
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 8192) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      }
      doc.addFileToVFS('NotoSansSC-Regular.ttf', btoa(binary));
      doc.addFont('NotoSansSC-Regular.ttf', 'NotoSansSC', 'normal');
      doc.setFont('NotoSansSC', 'normal');
    
      // 标题
      doc.setFontSize(20);
      doc.text('樟巢螟巡检报告', 105, 20, { align: 'center' });
    
      // 基本信息
      doc.setFontSize(12);
      doc.text(`任务名称: ${data.task_name}`, 20, 40);
      doc.text(`所属区域: ${data.region_path || '-'}`, 20, 50);
      doc.text(`巡检区域说明: ${data.area_name || '-'}`, 20, 60);
      doc.text(`操作员: ${data.operator || '-'}`, 20, 70);
      doc.text(`地块面积: ${data.plot_area_mu != null ? `${data.plot_area_mu} 亩` : '-'}`, 20, 80);
      doc.text(`林业局小班号: ${data.forestry_sub_compartment || '-'}`, 20, 90);
      doc.text(`创建时间: ${parseServerTime(data.created_at).toLocaleString()}`, 20, 100);
      doc.text(`完成时间: ${data.completed_at ? parseServerTime(data.completed_at).toLocaleString() : '-'}`, 20, 110);

      // 统计信息
      doc.text('统计信息', 20, 125);
      doc.text(`图片总数: ${data.total_images}`, 30, 135);
      doc.text(`已处理: ${data.processed_images}`, 30, 145);
      doc.text(`疑似虫巢点: ${data.nests.length} 个`, 30, 155);
    
      // 疑似虫巢点列表表格
      const tableData = data.nests.map(nest => [
        nest.nest_code,
        nest.latitude.toFixed(6),
        nest.longitude.toFixed(6),
        severityText(nest.severity),
        `${(nest.confidence * 100).toFixed(1)}%`,
        nest.detection_count
      ]);
    
      (doc as any).autoTable({
        startY: 170,
        head: [['编号', '纬度', '经度', '严重程度', '置信度', '候选支持数']],
        body: tableData,
        theme: 'grid',
        styles: { fontSize: 10, font: 'NotoSansSC', fontStyle: 'normal' },
        headStyles: { fillColor: [66, 139, 202], fontStyle: 'normal' }
      });
    
      doc.save(`巡检报告_${data.task_name}_${new Date().toISOString().split('T')[0]}.pdf`);
      message.success('PDF报告已导出');
    } catch (error) {
      message.error(error instanceof Error ? error.message : 'PDF报告导出失败');
    } finally {
      setPdfLoading(false);
    }
  };

  const exportExcel = async () => {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    
    // 基本信息sheet
    const infoData = [
      ['任务名称', data.task_name],
      ['所属区域', data.region_path || '-'],
      ['巡检区域说明', data.area_name || '-'],
      ['操作员', data.operator || '-'],
      ['地块面积', data.plot_area_mu != null ? `${data.plot_area_mu} 亩` : '-'],
      ['林业局小班号', data.forestry_sub_compartment || '-'],
      ['创建时间', parseServerTime(data.created_at).toLocaleString()],
      ['完成时间', data.completed_at ? parseServerTime(data.completed_at).toLocaleString() : '-'],
      ['图片总数', data.total_images],
      ['已处理', data.processed_images],
      ['疑似虫巢点', data.nests.length],
    ];
    const infoWs = XLSX.utils.aoa_to_sheet(infoData);
    XLSX.utils.book_append_sheet(wb, infoWs, '基本信息');
    
    // 疑似虫巢点列表sheet
    const nestsData = data.nests.map(nest => ({
      '编号': nest.nest_code,
      '纬度': nest.latitude,
      '经度': nest.longitude,
      '严重程度': severityText(nest.severity),
      '置信度': `${(nest.confidence * 100).toFixed(1)}%`,
      '候选支持数': nest.detection_count,
    }));
    const nestsWs = XLSX.utils.json_to_sheet(nestsData);
    XLSX.utils.book_append_sheet(wb, nestsWs, '疑似点列表');
    
    XLSX.writeFile(wb, `巡检报告_${data.task_name}_${new Date().toISOString().split('T')[0]}.xlsx`);
    message.success('Excel报告已导出');
  };

  const exportCSV = async () => {
    const XLSX = await import('xlsx');
    const csvData = data.nests.map(nest => ({
      编号: nest.nest_code,
      纬度: nest.latitude,
      经度: nest.longitude,
      严重程度: severityText(nest.severity),
      置信度: nest.confidence,
      候选支持数: nest.detection_count,
    }));
    
    const ws = XLSX.utils.json_to_sheet(csvData);
    const csv = XLSX.utils.sheet_to_csv(ws);
    
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `疑似虫巢点数据_${data.task_name}_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
    
    message.success('CSV文件已导出');
  };

  // T5：Word 报告由后端 python-docx 生成，前端 fetch 下载
  const exportWord = async () => {
    setWordLoading(true);
    try {
      await downloadTaskReportDocx(data.task_id, data.task_name);
      message.success('Word报告已导出');
    } catch {
      message.error('Word报告导出失败');
    } finally {
      setWordLoading(false);
    }
  };

  return (
    <>
      <Button 
        type={primary ? 'primary' : 'default'}
        disabled={disabled}
        icon={<Icon name="download" />}
        onClick={() => setModalVisible(true)}
      >
        导出报告
      </Button>
      
      <Modal
        title="导出报告"
        open={modalVisible}
        onCancel={() => setModalVisible(false)}
        footer={null}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {disabled && <span role="status">数据还没有取完整，暂时不能导出。请重新加载后再试。</span>}
          <Button 
            size="large"
            disabled={disabled}
            onClick={exportPDF}
            loading={pdfLoading}
            block
          >
            导出PDF报告
          </Button>
          <Button 
            size="large"
            disabled={disabled}
            onClick={exportExcel}
            block
          >
            导出Excel报告
          </Button>
          <Button
            size="large"
            disabled={disabled}
            onClick={exportWord}
            loading={wordLoading}
            block
          >
            导出Word报告
          </Button>
          <Button 
            size="large"
            disabled={disabled}
            onClick={exportCSV}
            block
          >
            导出CSV数据
          </Button>
        </div>
      </Modal>
    </>
  );
};

export default ReportGenerator;
