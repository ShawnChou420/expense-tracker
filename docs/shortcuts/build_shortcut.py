"""
產生 iPhone 捷徑「ET AutoPay」（未簽署）。公開模板，捷徑本身不含任何金鑰或配對碼。
用法（macOS）：
  python3 docs/shortcuts/build_shortcut.py
  shortcuts sign --mode anyone --input "ET AutoPay.shortcut" --output "ET AutoPay signed.shortcut"
然後打開簽署後的檔案加入捷徑（名稱必須是 ET AutoPay），再從 iPhone 用 iCloud 分享連結，
設定到 VITE_QUICK_ENTRY_SHORTCUT_URL（或 src/config/quickEntry.js）。

同一個捷徑有兩種模式：
- 帳號配對：App 用 shortcuts://run-shortcut 傳入一次性配對碼（etp_ 開頭）→ activate 換記帳金鑰 →
  存檔 → 重新讀出 → confirm。成功訊息只來自後端 confirm 的回應；存檔失敗或 API 錯誤不會顯示成功。
- 消費記帳：Apple Pay「交易」自動化執行本捷徑，交易資料是捷徑輸入 → 讀金鑰 → POST /api/quick-expense。

⚠️ 需 iPhone 實機確認：交易自動化把交易傳進「既有捷徑」時的屬性名稱（Amount／Merchant／Card or Pass）。
   不假設 WFWalletTransactionTrigger 在分享捷徑中可用（觸發條件不會隨 iCloud 連結安裝）。
"""
import plistlib, re, uuid

API = 'https://expense-tracker-api-gmpi.onrender.com/api'
NAME = 'ET AutoPay'
VERSION = '2.0.0'
# 與舊版「Expense Tracker 記帳」的 expense-tracker-key.txt 分開，兩個捷徑互不影響
KEY_FILE = 'et-autopay-token.txt'
U = lambda: str(uuid.uuid4()).upper()


def tts(text, attachments=None):
    v = {'string': text}
    if attachments: v['attachmentsByRange'] = attachments
    return {'Value': v, 'WFSerializationType': 'WFTextTokenString'}
def var(a): return {'Value': a, 'WFSerializationType': 'WFTextTokenAttachment'}
def one(a): return tts('￼', {'{0, 1}': a})
EXT = {'Type': 'ExtensionInput'}
def ext_prop(prop): return {'Type': 'ExtensionInput',
    'Aggrandizements': [{'Type': 'WFPropertyVariableAggrandizement', 'PropertyName': prop}]}
def out(uuid_, name): return {'Type': 'ActionOutput', 'OutputUUID': uuid_, 'OutputName': name}
def headers(a):
    return {'Value': {'WFDictionaryFieldValueItems': [
        {'WFItemType': 0, 'WFKey': tts('Authorization'), 'WFValue': tts('Bearer ￼', {'{7, 1}': a})}]},
        'WFSerializationType': 'WFDictionaryFieldValue'}
def json_body(pairs):
    return {'Value': {'WFDictionaryFieldValueItems': [
        {'WFItemType': 0, 'WFKey': tts(k), 'WFValue': v if isinstance(v, dict) and 'Value' in v else one(v)}
        for k, v in pairs]}, 'WFSerializationType': 'WFDictionaryFieldValue'}
def act(ident, **p): return {'WFWorkflowActionIdentifier': 'is.workflow.actions.' + ident, 'WFWorkflowActionParameters': p}
def get_key(uuid_, source, key):
    return act('getvalueforkey', UUID=uuid_, WFInput=var(out(source, 'Contents of URL')), WFDictionaryKey=key,
               WFGetDictionaryValueType='Value')
def notify(body): return act('notification', WFNotificationActionTitle=NAME, WFNotificationActionBody=body)
def msg_or_detail(m, d):
    # 成功時後端回 message；失敗（400／401／409／422／429）時回 detail，兩個都顯示
    return tts('￼￼', {'{0, 1}': out(m, 'Dictionary Value'), '{1, 1}': out(d, 'Dictionary Value')})
# WFCondition：8＝開頭是，100＝有任何值
def if_(group, condition, subject, text=None):
    p = dict(GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=condition,
             WFInput={'Type': 'Variable', 'Variable': var(subject)})
    if text is not None: p['WFConditionalActionString'] = tts(text)
    return act('conditional', **p)
def else_(group): return act('conditional', GroupingIdentifier=group, WFControlFlowMode=1)
def end(group): return act('conditional', GroupingIdentifier=group, WFControlFlowMode=2)

MODE, PAIR_OK, KEY_OK = U(), U(), U()
activate, token, actErr, saved, keyFile, confirm, cMsg, cErr = U(), U(), U(), U(), U(), U(), U(), U()
txKey, txAt, post, pMsg, pErr = U(), U(), U(), U(), U()

actions = [
    act('comment', WFCommentActionText=f'{NAME} {VERSION}：Expense Tracker 的 Apple Pay 自動記帳。'
        '在 App 按「一鍵連結我的帳號」會傳入一次性配對碼並自動完成連結；Apple Pay 交易自動化執行時記一筆支出。'
        '這個捷徑本身不含任何金鑰。'),
    if_(MODE, 8, EXT, 'etp_'),
    # ---- 帳號配對 ----
    act('downloadurl', UUID=activate, WFURL=API + '/quick-entry/activate', WFHTTPMethod='POST', WFHTTPBodyType='JSON',
        WFJSONValues=json_body([('pairingCode', EXT), ('shortcutVersion', tts(VERSION))])),
    get_key(token, activate, 'token'),
    if_(PAIR_OK, 100, out(token, 'Dictionary Value')),
    act('documentpicker.save', UUID=saved, WFInput=var(out(token, 'Dictionary Value')), WFAskWhereToSave=False,
        WFFileDestinationPath=tts(KEY_FILE), WFSaveFileOverwrite=True),
    # 重新讀出存好的金鑰再確認：確保之後的交易真的讀得到
    act('documentpicker.open', UUID=keyFile, WFGetFilePath=tts(KEY_FILE), WFShowFilePicker=False,
        WFFileErrorIfNotFound=True),
    act('downloadurl', UUID=confirm, WFURL=API + '/quick-entry/confirm', WFHTTPMethod='POST', ShowHeaders=True,
        WFHTTPHeaders=headers(out(keyFile, 'File')), WFHTTPBodyType='JSON', WFJSONValues=json_body([])),
    get_key(cMsg, confirm, 'message'),
    get_key(cErr, confirm, 'detail'),
    notify(msg_or_detail(cMsg, cErr)),
    else_(PAIR_OK),
    get_key(actErr, activate, 'detail'),
    notify(tts('連結失敗：￼', {'{5, 1}': out(actErr, 'Dictionary Value')})),
    end(PAIR_OK),
    else_(MODE),
    # ---- 消費記帳（Apple Pay 交易自動化） ----
    act('documentpicker.open', UUID=txKey, WFGetFilePath=tts(KEY_FILE), WFShowFilePicker=False,
        WFFileErrorIfNotFound=False),
    if_(KEY_OK, 100, out(txKey, 'File')),
    # 交易時間（ISO 8601，含時區）：後端用來決定雪梨日期，並顯示在消費詳情
    act('format.date', UUID=txAt, WFDateFormatStyle='ISO 8601', WFISO8601IncludeTime=True,
        WFDate=one({'Type': 'CurrentDate'})),
    # 只送來源確實提供的欄位：金額、商家、卡片、交易時間；不送幣別或交易編號（Wallet 沒有提供）
    act('downloadurl', UUID=post, WFURL=API + '/quick-expense', WFHTTPMethod='POST', ShowHeaders=True,
        WFHTTPHeaders=headers(out(txKey, 'File')), WFHTTPBodyType='JSON',
        WFJSONValues=json_body([('amount', ext_prop('Amount')), ('merchant', ext_prop('Merchant')),
                                ('card', ext_prop('Card or Pass')), ('transactionAt', out(txAt, 'Formatted Date'))])),
    get_key(pMsg, post, 'message'),
    get_key(pErr, post, 'detail'),
    notify(msg_or_detail(pMsg, pErr)),
    else_(KEY_OK),
    notify(tts('找不到記帳設定，請回到 Expense Tracker 按「一鍵連結我的帳號」')),
    end(KEY_OK),
    end(MODE),
]

wf = {
    'WFWorkflowClientVersion': '5114.0.8.3',
    'WFWorkflowMinimumClientVersion': 900,
    'WFWorkflowMinimumClientVersionString': '900',
    'WFWorkflowHasShortcutInputVariables': True,
    'WFWorkflowHasOutputFallback': False,
    'WFWorkflowIcon': {'WFWorkflowIconStartColor': 463140863, 'WFWorkflowIconGlyphNumber': 61440},
    # 配對碼是文字；交易由自動化傳入（實機確認是否需要額外的輸入類型）
    'WFWorkflowInputContentItemClasses': ['WFStringContentItem', 'WFRichTextContentItem', 'WFURLContentItem',
                                          'WFGenericFileContentItem', 'WFDictionaryContentItem'],
    'WFWorkflowOutputContentItemClasses': [],
    'WFQuickActionSurfaces': [],
    'WFWorkflowTypes': ['WFWorkflowTypeShowInSearch'],
    'WFWorkflowImportQuestions': [],
    'WFWorkflowActions': actions,
}


def build(path=f'{NAME}.shortcut'):
    raw = plistlib.dumps(wf, fmt=plistlib.FMT_BINARY)
    # 公開模板不得包含任何真實金鑰或配對碼
    assert not re.search(rb'qe_[A-Za-z0-9]{32}', raw), 'key leaked!'
    assert not re.search(rb'etp_[A-Za-z0-9]{32}', raw), 'pairing code leaked!'
    with open(path, 'wb') as f:
        f.write(raw)
    return raw


if __name__ == '__main__':
    raw = build()
    print('ok', NAME, VERSION, len(raw), 'bytes,', len(actions), 'actions')
