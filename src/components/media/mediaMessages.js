// Local messages stay with the lazy-loaded diary features. Keep the four translations together.
const copy = {
  saveFirst: [
    '日記尚未存好，請先儲存文字再上傳。',
    'Save your diary text before uploading.',
    '日記の文章を保存してからアップロードしてください。',
    '일기를 먼저 저장한 후 업로드하세요.',
  ],
  title: ['私人相簿', 'Private album', '非公開アルバム', '비공개 앨범'],
  today: ['照片與影片', 'Photos & videos', '写真と動画', '사진 및 동영상'],
  pick: ['選相簿', 'Library', '写真を選ぶ', '앨범'],
  take: ['拍照', 'Photo', '撮影', '사진 촬영'],
  record: ['錄影', 'Video', '動画撮影', '동영상 촬영'],
  limit: [
    '每天最多 6 張照片（每張 15 MB）及 1 支影片（60 秒、100 MB）。',
    'Up to 6 photos (15 MB each) and 1 video (60 seconds, 100 MB) per day.',
    '1 日あたり写真 6 枚（各 15 MB）、動画 1 本（60 秒、100 MB）まで。',
    '하루에 사진 6장(각 15 MB), 동영상 1개(60초, 100 MB)까지 올릴 수 있어요.',
  ],
  details: ['格式與隱私', 'Formats & privacy', '形式とプライバシー', '형식 및 개인정보'],
  support: [
    '支援 JPEG、PNG、WebP、MP4。HEIC 與 MOV 會嘗試轉檔，部分裝置無法先預覽。無法使用相機時可直接選相簿。',
    'Use JPEG, PNG, WebP or MP4. We try to convert HEIC and MOV. Some devices can’t preview them. If the camera is unavailable, use Library.',
    'JPEG、PNG、WebP、MP4 に対応しています。HEIC と MOV は変換を試みます。端末によってはプレビューできません。カメラが使えない場合は写真を選んでください。',
    'JPEG, PNG, WebP, MP4를 지원해요. HEIC 및 MOV는 변환을 시도하지만 미리보기가 안 될 수 있어요. 카메라를 쓸 수 없다면 앨범에서 선택하세요.',
  ],
  private: [
    '按「上傳」後才傳到私人儲存空間。原檔可能保留定位資訊，預覽圖會移除。請勿分享有效 5 分鐘的私人連結。',
    'Files stay on this device until you upload. Originals may include location data. Previews remove it. Keep 5-minute access links private.',
    'アップロード前のファイルは端末内のみにあります。元ファイルには位置情報が残る場合がありますが、プレビューでは削除します。5 分間有効なリンクは共有しないでください。',
    '업로드 전까지 파일은 기기에만 있어요. 원본에 남을 수 있는 위치 정보는 미리보기에서 제거돼요. 5분 동안 유효한 비공개 링크를 공유하지 마세요.',
  ],
  upload: [
    '上傳 {count} 個檔案',
    'Upload {count}',
    '{count} 件をアップロード',
    '파일 {count}개 업로드',
  ],
  used: [
    '已用 {used} / {total} MB',
    '{used} of {total} MB used',
    '{total} MB 中 {used} MB 使用',
    '{total} MB 중 {used} MB 사용',
  ],
  empty: [
    '這個月還沒有照片或影片。選一天，留下回憶。',
    'No photos or videos this month. Pick a day to add a memory.',
    'この月にはまだ写真や動画がありません。日付を選んで思い出を残しましょう。',
    '이번 달에는 아직 사진이나 동영상이 없어요. 날짜를 선택해 추억을 남겨 보세요.',
  ],
  cloudOff: [
    '目前暫停上傳，文字日記仍可使用。',
    'Uploads are paused. You can still write in your diary.',
    'アップロードは一時停止中です。日記の文章は保存できます。',
    '지금은 업로드할 수 없지만 일기는 쓸 수 있어요.',
  ],
  verify: [
    '驗證信箱後即可上傳',
    'Verify your email to upload',
    'メールを確認してアップロード',
    '이메일 인증 후 업로드',
  ],
  loading: ['正在載入相簿…', 'Loading album…', 'アルバムを読み込み中…', '앨범을 불러오는 중…'],
  reload: ['重新整理相簿', 'Reload album', 'アルバムを再読み込み', '앨범 새로고침'],
  retry: ['重試', 'Retry', '再試行', '다시 시도'],
  remove: ['移除', 'Remove', '取り除く', '제거'],
  delete: ['刪除', 'Delete', '削除', '삭제'],
  cancel: ['取消', 'Cancel', 'キャンセル', '취소'],
  close: ['關閉', 'Close', '閉じる', '닫기'],
  previous: ['向前移', 'Move earlier', '前に移動', '앞으로 이동'],
  next: ['向後移', 'Move later', '後ろに移動', '뒤로 이동'],
  leave: [
    '離開後要重選尚未上傳的檔案。已送出的檔案會繼續處理。',
    'If you leave, select unsent files again next time. Submitted files will keep processing.',
    '未送信のファイルは次回選び直してください。送信済みのファイルは引き続き処理されます。',
    '나가면 보내지 않은 파일을 다시 선택해야 해요. 이미 보낸 파일은 계속 처리돼요.',
  ],
  leaveNow: ['離開', 'Leave', '移動する', '나가기'],
  deleteConfirm: [
    '要刪除這個檔案嗎？刪除後無法復原，文字與心情會保留。',
    'Delete this file permanently? Your diary text and mood will stay.',
    'このファイルを完全に削除しますか？日記の文章と気分は残ります。',
    '파일을 영구 삭제할까요? 일기 내용과 기분은 남아요.',
  ],
  queued: ['尚未上傳', 'Not uploaded', '未送信', '업로드 전'],
  checking: ['正在檢查…', 'Checking…', '確認中…', '확인 중…'],
  processing: [
    '正在處理，可先離開',
    'Processing. You can leave.',
    '処理中。画面を閉じられます。',
    '처리 중이에요. 나가도 돼요.',
  ],
  pending: [
    '上傳未完成，請移除後重選。',
    'Upload interrupted. Remove and reselect.',
    '未送信です。取り除いて選び直してください。',
    '업로드가 중단됐어요. 제거한 후 다시 선택하세요.',
  ],
  photo: ['照片', 'Photo', '写真', '사진'],
  video: ['影片', 'Video', '動画', '동영상'],
  hidden: ['已隱藏', 'Hidden', '非表示', '숨김'],
  noPreview: [
    '這台裝置無法預覽，請嘗試轉成 JPEG 或 H.264 MP4。',
    'Preview unavailable here. Try JPEG or H.264 MP4.',
    'この端末では表示できません。JPEG または H.264 MP4 形式をお試しください。',
    '이 기기에서 미리 볼 수 없어요. JPEG 또는 H.264 MP4를 사용해 보세요.',
  ],
  saveOriginal: ['下載原檔', 'Download original', '元のファイルを保存', '원본 다운로드'],
  selectAgain: [
    '請重新選檔。',
    'Select the file again.',
    '選び直してください。',
    '파일을 다시 선택하세요.',
  ],
  MEDIA_SIZE: [
    '檔案為空或大小超出限制。',
    'File is empty or exceeds the size limit.',
    '空のファイルまたは容量超過です。',
    '빈 파일이거나 용량이 너무 커요.',
  ],
  MEDIA_DURATION: [
    '請選擇 60 秒以內的影片。',
    'Choose a video up to 60 seconds.',
    '60 秒以内の動画を選んでください。',
    '60초 이내 동영상을 선택하세요.',
  ],
  MEDIA_TYPE: [
    '格式不符，請改用 JPEG、PNG、WebP 或 H.264/AAC MP4。',
    'Unsupported format. Try JPEG, PNG, WebP or H.264/AAC MP4.',
    '非対応の形式です。JPEG、PNG、WebP または H.264/AAC MP4 をお試しください。',
    '지원하지 않는 형식이에요. JPEG, PNG, WebP 또는 H.264/AAC MP4를 사용하세요.',
  ],
  MEDIA_DIMENSIONS: [
    '解析度過高，請縮小照片或影片。',
    'Resolution too high. Try a smaller image or video.',
    '解像度が高すぎます。小さいサイズに変更してください。',
    '해상도가 너무 높아요. 크기를 줄여 주세요.',
  ],
  MEDIA_DECODE: [
    '檔案無法解碼。請先在裝置轉成 JPEG 或 H.264 MP4。',
    'Couldn’t read this file. Convert to JPEG or H.264 MP4 first.',
    '読み取れません。JPEG または H.264 MP4 に変換してください。',
    '읽을 수 없어요. JPEG 또는 H.264 MP4로 변환하세요.',
  ],
  MEDIA_QUOTA: [
    '剩餘空間不足。請先刪除不需要的檔案。',
    'Insufficient space. Remove a file first.',
    '空き容量が不足しています。不要なファイルを削除してください。',
    '공간이 부족해요. 불필요한 파일을 삭제하세요.',
  ],
  MEDIA_PHOTOS: [
    '當天最多 6 張照片。',
    'Limit of 6 photos per day.',
    '写真は 1 日 6 枚までです。',
    '하루에 사진 6장까지 올릴 수 있어요.',
  ],
  MEDIA_VIDEOS: [
    '當天最多 1 支影片。',
    'Limit of 1 video per day.',
    '動画は 1 日 1 本までです。',
    '하루에 동영상 1개까지 올릴 수 있어요.',
  ],
  MEDIA_RATE: [
    '操作太頻繁，請稍後再試。',
    'Too many attempts. Try again later.',
    'しばらくしてから再試行してください。',
    '요청이 너무 많아요. 잠시 후 다시 시도하세요.',
  ],
  MEDIA_ORDER: [
    '相簿內容已變更，請重新載入。',
    'The album changed. Reload to reorder.',
    '内容が更新されました。再読み込みしてください。',
    '앨범이 변경됐어요. 다시 불러오세요.',
  ],
  MEDIA_EXPIRED: [
    '上傳已逾時，請重試。',
    'Upload expired. Try again.',
    '有効期限切れです。再試行してください。',
    '업로드 시간이 지났어요. 다시 시도하세요.',
  ],
  MEDIA_MISSING: [
    '找不到檔案，請重新載入。',
    'File not found. Reload the album.',
    'ファイルがありません。再読み込みしてください。',
    '파일을 찾을 수 없어요. 다시 불러오세요.',
  ],
  MEDIA_PROCESSING: [
    '處理失敗，請稍後重試。',
    'Processing failed. Try again later.',
    '処理に失敗しました。後で再試行してください。',
    '처리하지 못했어요. 잠시 후 다시 시도하세요.',
  ],
  MEDIA_NETWORK: [
    '無法連線。請檢查網路後重試。',
    'Connection failed. Check your network and retry.',
    '接続できません。ネットワークを確認して再試行してください。',
    '연결할 수 없어요. 네트워크를 확인한 후 다시 시도하세요.',
  ],
}

export const mediaMessages = Object.fromEntries(
  ['zh-TW', 'en-AU', 'ja', 'ko'].map((lang, index) => [
    lang,
    Object.fromEntries(Object.entries(copy).map(([key, values]) => [key, values[index]])),
  ]),
)

export function mediaError(error) {
  const key = typeof error === 'string' ? error : error?.message
  if (key === 'MEDIA_UNAVAILABLE') return 'cloudOff'
  if (key === 'MEDIA_VERIFY') return 'verify'
  return key?.startsWith?.('MEDIA_') && Object.hasOwn(copy, key) ? key : 'MEDIA_NETWORK'
}
