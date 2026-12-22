import { useState } from 'react';
import { useTranslation } from 'react-i18next';
// Image của React Native, không dùng expo-image — xem lý do ở MenuItemCard (blur của AppModal).
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Spinner } from '@/src/components/ui/spinner';

import { waitLevelOf } from '@/src/data/batching';
import { NumberBox } from '@/src/components/number-box';
import { SizeBadge } from '@/src/components/pos/order-line-view';
import { durationSince } from '@/src/data/format';
import { customOptions, optionLabel } from '@/src/data/order-utils';
import { SIZE_GROUP_ID, type Batch } from '@/src/data/types';
import { fontFamily } from '@/src/theme/typography';
import { useAppTheme } from '@/src/theme/use-theme';
import { Icon } from '../ui/icon';
import { Txt } from '../ui/txt';

/**
 * Màu ngữ nghĩa cố định — không đổi theo màu thương hiệu (BR-42). Dùng chung cho thẻ mẻ và cột
 * Sẵn sàng nhận (khách chờ lấy đồ lâu).
 */
export const WAIT_LEVEL_COLOR = {
  'bình thường': undefined,
  'sắp trễ': { bg: '#FFF3D6', border: '#B7791F' },
  trễ: { bg: '#FBDBD8', border: '#C0392B' },
} as const;

const ACTION_BLACK = '#111111';

/** Số dòng hiện sẵn trên thẻ; phần còn lại bấm "+N phần nữa" để mở. */
const MAX_VISIBLE_CUPS = 4;

function BigButton({
  label,
  icon,
  active,
  onPress,
  flex,
  small,
  loading,
  disabled,
}: {
  label: string;
  icon?: 'play' | 'check' | 'done';
  active?: boolean;
  onPress: () => void;
  flex?: boolean;
  /** nút gọn trên từng dòng ly — chừa chỗ cho chữ tuỳ chọn khi thẻ hẹp */
  small?: boolean;
  /** đang gửi thao tác của chính nút này → vòng quay thay icon (nút gọn: thay chữ) */
  loading?: boolean;
  /** đang có thao tác khác chạy → khoá và làm mờ */
  disabled?: boolean;
}) {
  const theme = useAppTheme();
  // nút chính dưới thẻ (Bắt đầu làm / Đã thực hiện xong / Xong tất cả) luôn đen, không theo màu thương hiệu
  const bg = active ? ACTION_BLACK : theme.fill_base;
  const fg = active ? '#FFFFFF' : theme.color_text_base;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.bigBtn,
        small && styles.smallBtn,
        flex && { flexGrow: 1 },
        { backgroundColor: bg, borderColor: active ? ACTION_BLACK : theme.border_color_base },
        disabled && !loading && styles.btnDisabled,
        pressed && { opacity: 0.7 },
      ]}>
      {loading ? (
        <Spinner size="small" color={fg} />
      ) : icon ? (
        <Icon name={icon} size={19} color={fg} />
      ) : null}
      {loading && small ? null : <Txt style={[styles.bigBtnText, { color: fg }]}>{label}</Txt>}
    </Pressable>
  );
}

/**
 * Một mẻ trong hàng đợi pha chế (BA-01, BA-02). Chưa bắt đầu: nút "Bắt đầu mẻ". Đã bắt đầu:
 * "Xong" từng ly hoặc cả mẻ. Chỉ tuỳ chọn khác mặc định được in đậm; ghi chú nổi bật (mục 4.7).
 * Không còn tên bàn — loại hình trả trước theo số gọi.
 */
export function BatchCard({
  batch,
  image,
  now,
  onStart,
  onFinish,
  busy,
  disabled,
}: {
  batch: Batch;
  /** ảnh minh hoạ món (lấy từ menu theo menuItemId); thiếu thì hiện ô thay thế */
  image?: string;
  now: number;
  onStart: (lineIds: string[]) => void;
  /** `part`: 'all' = Xong tất cả, hoặc id dòng ly khi bấm Xong từng ly — để hiện vòng quay đúng nút */
  onFinish: (lineIds: string[], part: string) => void;
  /** nút đang xử lý trong thẻ này: 'start' | 'all' | id dòng ly */
  busy?: string | null;
  /** đang có thao tác khác chạy trên màn hình → khoá các nút */
  disabled?: boolean;
}) {
  const theme = useAppTheme();
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const level = WAIT_LEVEL_COLOR[waitLevelOf(batch.oldestPaidAt, now)];
  const lineIds = batch.entries.map((e) => e.line.id);
  const started = batch.state === 'started';
  // Mẻ chỉ một phần: không cần nút Xong từng phần, nút dưới chỉ ghi "Xong".
  const single = batch.entries.length === 1;
  // Giới hạn số dòng ly để các thẻ trong grid không chênh chiều cao quá nhiều.
  const hiddenCount = expanded ? 0 : Math.max(0, batch.entries.length - MAX_VISIBLE_CUPS);
  const visibleEntries = hiddenCount > 0 ? batch.entries.slice(0, MAX_VISIBLE_CUPS) : batch.entries;

  return (
    // Giấy sticky note dán lên bảng: giấy màu pastel góc vuông, không viền, dải keo phía trên, bóng đổ đậm về phía dưới.
    // Màu giấy theo trạng thái mẻ; mức chờ báo bằng nhãn "Khách chờ" có nền màu.
    <View
      style={[
        styles.card,
        { backgroundColor: started ? PAPER.started : PAPER.waiting },
      ]}>
      <View style={styles.cardInner}>
      {/* dải keo phía trên của tờ note, hơi sẫm hơn phần giấy còn lại */}
      <View pointerEvents="none" style={styles.glueStrip} />
      {/* Ảnh nhỏ bên trái để nhận món nhanh; tên món chiếm phần còn lại, số ly + thời gian chờ
          nằm dòng dưới để không lẹm tên. */}
      <View style={styles.headRow}>
        {image ? (
          <Image
            source={{ uri: image }}
            style={[styles.thumb, { backgroundColor: theme.fill_body }]}
            resizeMode="cover"
            // Ảnh menu là ảnh gốc upload (tới 5MB): giải nén theo kích thước ô thay vì full-size.
            resizeMethod="resize"
            fadeDuration={150}
          />
        ) : (
          <View style={[styles.thumb, styles.thumbPlaceholder, { backgroundColor: theme.fill_body }]}>
            <Icon name="brand" size={24} color={theme.color_text_caption} strokeWidth={1.4} />
          </View>
        )}
        <View style={styles.head}>
          {/* Size nằm trong khung cạnh tên món — giống dòng món ở giỏ hàng. */}
          <View style={styles.nameRow}>
            <Txt style={styles.name} numberOfLines={2}>
              {batch.name}
            </Txt>
            {batch.sizeLabel ? <SizeBadge label={batch.sizeLabel} /> : null}
          </View>
          <View style={styles.metaRow}>
            <Txt style={styles.meta} muted numberOfLines={1}>
              {t('baristaQueue.cupCount', { count: batch.cupCount })}
              {started ? ` · ${t('baristaQueue.inProgress')}` : ''}
            </Txt>
            <View style={[styles.waitBadge, level ? { backgroundColor: level.bg } : null]}>
              <Txt style={[styles.wait, level ? { color: level.border } : null]} numberOfLines={1}>
                {t('baristaQueue.waited', { duration: durationSince(batch.oldestPaidAt, now) })}
              </Txt>
            </View>
          </View>
        </View>
      </View>

      <View style={[styles.cups, { borderColor: theme.border_color_thin }]}>
        {visibleEntries.map((e, index) => {
          const extras = customOptions(e.line.options).filter((o) => o.groupId !== SIZE_GROUP_ID);
          return (
            <View
              key={e.line.id}
              style={[
                styles.cupRow,
                // Đường kẻ giữa các ly — tách từng đơn/bàn như từng dòng món trong giỏ hàng, đậm hơn đường viền thẻ để dễ thấy.
                index > 0 && { borderTopWidth: 1, borderTopColor: theme.border_color_base },
              ]}>
              {/* Số bàn để biết mang ly ra bàn nào; đơn chưa gán bàn mới hiện số đơn. Cùng ô số với cột Sẵn sàng nhận. */}
              <NumberBox
                style={styles.numberBox}
                label={e.tableNumber != null ? t('baristaQueue.tableLabel') : t('baristaQueue.orderLabel')}
                value={e.tableNumber != null ? String(e.tableNumber) : String(e.callNumber)}
              />
              <View style={styles.cupInfo}>
                {/* Mỗi tuỳ chọn/topping một dòng gạch đầu dòng, kèm tên nhóm ("Đường: …") như trong giỏ hàng. */}
                {extras.length ? (
                  extras.map((o, i) => (
                    <View key={`${o.choiceId}-${i}`} style={styles.bulletRow}>
                      <Txt style={[styles.cupText, { color: theme.color_text_caption }]}>•</Txt>
                      <Txt style={[styles.cupText, styles.bulletText]}>
                        {o.label.startsWith('+') ? `Thêm ${o.label.slice(1)}` : optionLabel(o)}
                      </Txt>
                    </View>
                  ))
                ) : (
                  <Txt style={[styles.cupText, styles.cupDefault]}>{t('baristaQueue.defaultOptions')}</Txt>
                )}
                {e.line.note ? (
                  <Txt style={styles.note} numberOfLines={2}>
                    ✎ {e.line.note}
                  </Txt>
                ) : null}
              </View>
              {/* Số lượng nằm bên phải như cột số lượng ở cột Sẵn sàng nhận. */}
              {e.line.qty > 1 ? <Txt style={styles.cupQty}>×{e.line.qty}</Txt> : null}
              {started && !single ? (
                <BigButton
                  small
                  label={t('baristaQueue.finishCup')}
                  loading={busy === e.line.id}
                  disabled={disabled}
                  onPress={() => onFinish([e.line.id], e.line.id)}
                />
              ) : null}
            </View>
          );
        })}
        {batch.entries.length > MAX_VISIBLE_CUPS ? (
          <Pressable
            hitSlop={6}
            onPress={() => setExpanded((v) => !v)}
            style={({ pressed }) => [styles.moreBtn, pressed && { opacity: 0.6 }]}>
            <Txt style={[styles.moreText, { color: theme.color_text_base }]}>
              {hiddenCount > 0
                ? t('baristaQueue.showMoreCups', { count: hiddenCount })
                : t('baristaQueue.showLessCups')}
            </Txt>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.btnRow}>
        {started ? (
          <BigButton
            label={single ? t('baristaQueue.finishSingle') : t('baristaQueue.finishBatch')}
            icon="done"
            active
            flex
            loading={busy === 'all'}
            disabled={disabled}
            onPress={() => onFinish(lineIds, 'all')}
          />
        ) : (
          <BigButton
            label={t('baristaQueue.startBatch')}
            icon="play"
            active
            flex
            loading={busy === 'start'}
            disabled={disabled}
            onPress={() => onStart(lineIds)}
          />
        )}
      </View>
      {/* mép dưới hơi cong lên: dải bóng mờ dọc cạnh dưới */}
      <View pointerEvents="none" style={styles.curlShade} />
      </View>
    </View>
  );
}

/** Màu giấy note cố định (không theo màu thương hiệu): vàng = chưa bắt đầu, xanh = đang pha. */
const PAPER = { waiting: '#FFF8C9', started: '#D4EBFF' } as const;

const styles = StyleSheet.create({
  // thẻ chỉ cao theo danh sách bàn/đơn bên trong — không flexGrow, để không giãn theo thẻ/cột bên cạnh
  // góc gần vuông như giấy thật; bóng lệch xuống dưới để tờ giấy như hơi tách khỏi bảng ở mép dưới
  card: {
    borderRadius: 2,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 7,
    shadowOffset: { width: 1, height: 6 },
    elevation: 6,
  },
  // paddingTop chừa dải keo phía trên để nội dung không nằm đè lên
  cardInner: { borderRadius: 2, padding: 14, paddingTop: 22, gap: 10, overflow: 'hidden' },
  glueStrip: { position: 'absolute', top: 0, left: 0, right: 0, height: 18, backgroundColor: 'rgba(0,0,0,0.035)' },
  curlShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 10, backgroundColor: 'rgba(0,0,0,0.045)' },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 64, height: 64, borderRadius: 8 },
  thumbPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  head: { flex: 1, gap: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flexShrink: 1, fontFamily: fontFamily.bold, fontSize: 17, lineHeight: 22 },
  // luôn 3 dòng trên mọi thẻ: tên món / "… ly · Đang pha" / nhãn "Khách chờ" riêng một dòng
  metaRow: { alignItems: 'flex-start', gap: 4 },
  meta: { fontSize: 14 },
  // lệch trái 6 = phần đệm của nền màu, để chữ "Khách chờ" thẳng hàng với dòng "… ly" khi chưa có màu
  waitBadge: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, marginLeft: -6 },
  wait: { fontFamily: fontFamily.bold, fontSize: 13, lineHeight: 18 },
  moreBtn: { alignSelf: 'flex-start', paddingVertical: 4 },
  moreText: { fontFamily: fontFamily.bold, fontSize: 13, textDecorationLine: 'underline' },
  cups: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 4 },
  cupRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10 },
  // ô Bàn/Đơn vuông 48×48, cao bằng nút "Xong" (BigButton minHeight 48); số 3 chữ số thì ô tự rộng ra.
  // Dòng tuỳ chọn tối thiểu cao bằng ô.
  numberBox: { height: 48, minWidth: 48 },
  cupInfo: { flex: 1, gap: 2, minHeight: 48, justifyContent: 'center' },
  bulletRow: { flexDirection: 'row', gap: 6 },
  bulletText: { flex: 1 },
  cupQty: { fontFamily: fontFamily.black, fontSize: 18, lineHeight: 24, alignSelf: 'center' },
  cupText: { fontFamily: fontFamily.bold, fontSize: 14, lineHeight: 20 },
  cupDefault: { fontFamily: fontFamily.regular, opacity: 0.55 },
  note: { fontFamily: fontFamily.bold, fontSize: 13 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  bigBtn: {
    minHeight: 48,
    minWidth: 80,
    borderWidth: 2,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  smallBtn: { minWidth: 60, paddingHorizontal: 10 },
  btnDisabled: { opacity: 0.45 },
  bigBtnText: { fontFamily: fontFamily.bold, fontSize: 15 },
});
