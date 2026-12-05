/** Pricing controls belong to the usage plugin; keep their text outside upstream catalogs. */
export const pricingTranslations = {
  'zh-CN': {
    context_tiers_enabled: '启用上下文阶梯计价',
    context_tiers_model_label: '{{model}}：上下文阶梯计价',
    context_tiers_hint: '仅影响此模型；关闭时按基础单价计算。',
    context_tiers_unsupported: '当前统计插件不支持此开关，请升级插件。',
    context_tiers_save_unconfirmed: '插件未确认开关已修改，请刷新后重试。',
    pricing_not_loaded: '价格尚未加载成功，请刷新后再修改。',
  },
  'zh-TW': {
    context_tiers_enabled: '啟用上下文階梯定價',
    context_tiers_model_label: '{{model}}：上下文階梯定價',
    context_tiers_hint: '僅影響此模型；關閉時按基礎單價計算。',
    context_tiers_unsupported: '目前的統計外掛不支援此開關，請升級外掛。',
    context_tiers_save_unconfirmed: '外掛尚未確認開關已修改，請重新整理後再試。',
    pricing_not_loaded: '價格尚未載入成功，請重新整理後再修改。',
  },
  en: {
    context_tiers_enabled: 'Enable context tier pricing',
    context_tiers_model_label: '{{model}}: context tier pricing',
    context_tiers_hint: 'Applies only to this model. When off, requests use base prices.',
    context_tiers_unsupported:
      'This statistics plugin does not support this switch. Please upgrade it.',
    context_tiers_save_unconfirmed: 'The plugin did not confirm the change. Refresh and try again.',
    pricing_not_loaded: 'Prices have not loaded. Refresh before making changes.',
  },
  ru: {
    context_tiers_enabled: 'Включить ступенчатую цену по контексту',
    context_tiers_model_label: '{{model}}: ступенчатая цена по контексту',
    context_tiers_hint: 'Только для этой модели. Если выключено, используется базовая цена.',
    context_tiers_unsupported:
      'Этот плагин статистики не поддерживает переключатель. Обновите плагин.',
    context_tiers_save_unconfirmed:
      'Плагин не подтвердил изменение. Обновите страницу и повторите попытку.',
    pricing_not_loaded: 'Цены ещё не загружены. Обновите страницу перед изменением.',
  },
  vi: {
    context_tiers_enabled: 'Bật giá theo bậc ngữ cảnh',
    context_tiers_model_label: '{{model}}: giá theo bậc ngữ cảnh',
    context_tiers_hint: 'Chỉ áp dụng cho mô hình này. Khi tắt, yêu cầu dùng giá cơ bản.',
    context_tiers_unsupported:
      'Plugin thống kê này chưa hỗ trợ công tắc. Vui lòng nâng cấp plugin.',
    context_tiers_save_unconfirmed: 'Plugin chưa xác nhận thay đổi. Hãy tải lại và thử lại.',
    pricing_not_loaded: 'Chưa tải được giá. Hãy tải lại trước khi thay đổi.',
  },
  ko: {
    context_tiers_enabled: '컨텍스트 구간별 요금 사용',
    context_tiers_model_label: '{{model}}: 컨텍스트 구간별 요금',
    context_tiers_hint: '이 모델에만 적용됩니다. 끄면 기본 요금이 적용됩니다.',
    context_tiers_unsupported:
      '이 통계 플러그인은 이 설정을 지원하지 않습니다. 플러그인을 업그레이드하세요.',
    context_tiers_save_unconfirmed:
      '플러그인이 변경을 확인하지 않았습니다. 새로고침 후 다시 시도하세요.',
    pricing_not_loaded: '요금을 불러오지 못했습니다. 새로고침 후 변경하세요.',
  },
  tr: {
    context_tiers_enabled: 'Bağlam kademeli fiyatlandırmasını etkinleştir',
    context_tiers_model_label: '{{model}}: bağlam kademeli fiyatlandırması',
    context_tiers_hint: 'Yalnızca bu modele uygulanır. Kapalıyken temel fiyatlar kullanılır.',
    context_tiers_unsupported:
      'Bu istatistik eklentisi bu ayarı desteklemiyor. Lütfen eklentiyi güncelleyin.',
    context_tiers_save_unconfirmed:
      'Eklenti değişikliği doğrulamadı. Sayfayı yenileyip tekrar deneyin.',
    pricing_not_loaded: 'Fiyatlar yüklenmedi. Değişiklik yapmadan önce sayfayı yenileyin.',
  },
} as const;
