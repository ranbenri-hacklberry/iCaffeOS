import json,sys
here='scripts/menu-import/i18n-menu-import.json'
tx=json.load(open(here))
for lang,idx in (('en',0),('ar',1)):
    p=f'src/locales/ui/{lang}.json'
    d=json.load(open(p))
    n=0
    for k,v in tx.items():
        if k not in d: d[k]=v[idx]; n+=1
    json.dump(d,open(p,'w'),ensure_ascii=False,indent=1); open(p,'a').write('\n')
    print(lang,'added',n)
