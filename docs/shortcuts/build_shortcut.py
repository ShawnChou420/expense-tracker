"""
產生 iPhone 捷徑「Expense Tracker 記帳」（未簽署）。捷徑本身不含任何金鑰。
用法（macOS）：
  python3 docs/shortcuts/build_shortcut.py
  shortcuts sign --mode anyone --input "Expense Tracker 記帳.shortcut" --output "Expense Tracker 記帳 signed.shortcut"
然後打開簽署後的檔案加入捷徑，再從 iPhone 用 iCloud 分享連結，填到 src/config/quickEntry.js。
"""
import plistlib, uuid
API = 'https://expense-tracker-api-gmpi.onrender.com/api'
KEY_FILE = 'expense-tracker-key.txt'
U = lambda: str(uuid.uuid4()).upper()

def tts(text, attachments=None):
    v = {'string': text}
    if attachments: v['attachmentsByRange'] = attachments
    return {'Value': v, 'WFSerializationType': 'WFTextTokenString'}
def att_var(a):
    return {'Value': a, 'WFSerializationType': 'WFTextTokenAttachment'}
EXT = {'Type': 'ExtensionInput'}
def out(uuid_, name): return {'Type': 'ActionOutput', 'OutputUUID': uuid_, 'OutputName': name}
def trig(prop): return {'Type': 'TriggerOutput', 'TriggerIdentifier': 'WFWalletTransactionTrigger',
    'Aggrandizements': [{'Type': 'WFPropertyVariableAggrandizement', 'PropertyName': prop}]}
def bearer(a): return tts('Bearer ￼', {'{7, 1}': a})
def headers(a):
    return {'Value': {'WFDictionaryFieldValueItems': [
        {'WFItemType': 0, 'WFKey': tts('Authorization'), 'WFValue': bearer(a)}]},
        'WFSerializationType': 'WFDictionaryFieldValue'}
def act(ident, **p): return {'WFWorkflowActionIdentifier': ident, 'WFWorkflowActionParameters': p}

G = U()
ping, pingMsg, keyFile, post, postMsg, postErr, txAt = U(), U(), U(), U(), U(), U(), U()
actions = [
  act('is.workflow.actions.comment', WFCommentActionText='Expense Tracker 記帳：App 按「連結我的帳號」會把金鑰傳進來存起來；用 Apple Pay 付款時讀出金鑰並記帳。這個捷徑本身不含任何金鑰。'),
  act('is.workflow.actions.conditional', GroupingIdentifier=G, WFControlFlowMode=0, WFCondition=8,
      WFInput={'Type': 'Variable', 'Variable': att_var(EXT)}, WFConditionalActionString=tts('qe_')),
  # --- 連結帳號：存金鑰、向後端確認 ---
  act('is.workflow.actions.documentpicker.save', WFInput=att_var(EXT), WFAskWhereToSave=False,
      WFFileDestinationPath=tts(KEY_FILE), WFSaveFileOverwrite=True),
  act('is.workflow.actions.downloadurl', UUID=ping, WFURL=API + '/quick-expense/ping', WFHTTPMethod='GET',
      ShowHeaders=True, WFHTTPHeaders=headers(EXT)),
  act('is.workflow.actions.getvalueforkey', UUID=pingMsg, WFInput=att_var(out(ping, 'Contents of URL')),
      WFDictionaryKey='message', WFGetDictionaryValueType='Value'),
  act('is.workflow.actions.notification', WFNotificationActionTitle='Expense Tracker',
      WFNotificationActionBody=tts('￼', {'{0, 1}': out(pingMsg, 'Dictionary Value')})),
  act('is.workflow.actions.conditional', GroupingIdentifier=G, WFControlFlowMode=1),
  # --- Apple Pay 付款：讀金鑰、記帳 ---
  act('is.workflow.actions.documentpicker.open', UUID=keyFile, WFGetFilePath=tts(KEY_FILE),
      WFShowFilePicker=False, WFFileErrorIfNotFound=True),
  # 交易時間（ISO 8601，含時區）：後端用來決定雪梨日期，並顯示在消費詳情
  act('is.workflow.actions.format.date', UUID=txAt, WFDateFormatStyle='ISO 8601', WFISO8601IncludeTime=True,
      WFDate=tts('￼', {'{0, 1}': {'Type': 'CurrentDate'}})),
  act('is.workflow.actions.downloadurl', UUID=post, WFURL=API + '/quick-expense', WFHTTPMethod='POST',
      ShowHeaders=True, WFHTTPHeaders=headers(out(keyFile, 'File')), WFHTTPBodyType='JSON',
      WFJSONValues={'Value': {'WFDictionaryFieldValueItems': [
          {'WFItemType': 0, 'WFKey': tts(k), 'WFValue': tts('￼', {'{0, 1}': v})}
          for k, v in [('amount', trig('Amount')), ('merchant', trig('Merchant')), ('card', trig('Card or Pass')),
                       ('transactionAt', out(txAt, 'Formatted Date'))]]},
          'WFSerializationType': 'WFDictionaryFieldValue'}),
  # 成功時後端回 message；失敗（400／401／409／422）時回 detail，兩個都顯示，才看得出哪裡錯
  act('is.workflow.actions.getvalueforkey', UUID=postMsg, WFInput=att_var(out(post, 'Contents of URL')),
      WFDictionaryKey='message', WFGetDictionaryValueType='Value'),
  act('is.workflow.actions.getvalueforkey', UUID=postErr, WFInput=att_var(out(post, 'Contents of URL')),
      WFDictionaryKey='detail', WFGetDictionaryValueType='Value'),
  act('is.workflow.actions.notification', WFNotificationActionTitle='Expense Tracker',
      WFNotificationActionBody=tts('￼￼', {'{0, 1}': out(postMsg, 'Dictionary Value'),
                                          '{1, 1}': out(postErr, 'Dictionary Value')})),
  act('is.workflow.actions.conditional', GroupingIdentifier=G, WFControlFlowMode=2),
]
wf = {
    'WFWorkflowClientVersion': '5114.0.8.3',
    'WFWorkflowMinimumClientVersion': 900,
    'WFWorkflowMinimumClientVersionString': '900',
    'WFWorkflowHasShortcutInputVariables': True,
    'WFWorkflowHasOutputFallback': False,
    'WFWorkflowIcon': {'WFWorkflowIconStartColor': -20702977, 'WFWorkflowIconGlyphNumber': 61440},
    'WFWorkflowInputContentItemClasses': ['WFStringContentItem', 'WFRichTextContentItem', 'WFURLContentItem'],
    'WFWorkflowOutputContentItemClasses': [],
    'WFQuickActionSurfaces': [],
    'WFWorkflowTypes': ['WFWorkflowTypeShowInSearch'],
}
wf['WFWorkflowActions'] = actions
wf['WFWorkflowImportQuestions'] = []
wf['WFWorkflowTriggers'] = [{'WFTriggerIdentifier': 'WFWalletTransactionTrigger', 'WFTriggerUUID': U(),
                             'WFTriggerSerializedParameters': {}}]
with open('Expense Tracker 記帳.shortcut', 'wb') as f:
    plistlib.dump(wf, f, fmt=plistlib.FMT_BINARY)
import re
raw = open('Expense Tracker 記帳.shortcut', 'rb').read()
assert not re.search(rb'qe_[A-Za-z0-9]{32}', raw), 'key leaked!'
print('ok', len(raw), 'actions', len(actions))
