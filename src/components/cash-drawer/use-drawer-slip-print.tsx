import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useBrand } from '@/src/branding/branding-context';
import { PrintErrorDialog } from '@/src/components/pos/print-error-dialog';
import { toast } from '@/src/components/ui/toast';
import type { DrawerCount } from '@/src/data/cash-drawer';
import { loadSlipSeller } from '@/src/services/printer/cash-drawer-slip';
import { printCashDrawerSlip } from '@/src/services/printer/print-service';
import { toPrintFailure, type PrintFailure } from '@/src/services/printer/printer-core';
import { useStation } from '@/src/stations/station-context';

/** Những gì cần để in một phiếu chốt két; đầu phiếu quán lấy từ bill của `receiptOrderId` (nếu có). */
export type DrawerSlipInput = {
  count: DrawerCount;
  stationName: string;
  /** số tờ từng mệnh giá; null khi không còn (vd. in lại từ chi tiết lần chốt) → phiếu bỏ bảng mệnh giá */
  denominations: Record<number, number> | null;
  periodStartedAt?: string | null;
  receiptOrderId?: string | null;
};

/**
 * In phiếu chốt két (dựng trên app, xem `printCashDrawerSlip`) — dùng chung cho bước cuối khi chốt và modal chi tiết
 * lần chốt. Lỗi máy in hiện `errorDialog` (đặt cạnh modal gọi in) có nút thử lại đúng phiếu vừa in.
 */
export function useDrawerSlipPrint() {
  const { t } = useTranslation();
  const brand = useBrand();
  const { selectedStation } = useStation();
  const [printing, setPrinting] = useState(false);
  const [failure, setFailure] = useState<PrintFailure | null>(null);
  const busy = useRef(false);
  const last = useRef<DrawerSlipInput | null>(null);

  const print = useCallback(
    async (input: DrawerSlipInput) => {
      if (busy.current) return;
      busy.current = true;
      last.current = input;
      setPrinting(true);
      try {
        const seller = await loadSlipSeller(input.receiptOrderId, { name: brand.displayName, logoUrl: brand.logo });
        await printCashDrawerSlip(
          {
            seller,
            stationName: input.stationName,
            count: input.count,
            denominations: input.denominations,
            periodStartedAt: input.periodStartedAt,
            printedAt: new Date().toISOString(),
          },
          selectedStation,
        );
        toast.success(t('cashDrawer.printed'), 1.5, undefined, false);
      } catch (reason) {
        setFailure(toPrintFailure(reason));
      } finally {
        busy.current = false;
        setPrinting(false);
      }
    },
    [brand.displayName, brand.logo, selectedStation, t],
  );

  const errorDialog = (
    <PrintErrorDialog
      failure={failure}
      onClose={() => setFailure(null)}
      onRetry={() => {
        setFailure(null);
        if (last.current) void print(last.current);
      }}
    />
  );

  return { printing, print, errorDialog, clearError: () => setFailure(null) };
}
