# spectrogram and level picture of renders: python3 -I tools/rack/look.py out.png a.wav [b.wav ...]
import sys,wave
import numpy as np
from PIL import Image,ImageDraw
rows=[]
for f in sys.argv[2:]:
    w=wave.open(f); sr=w.getframerate(); x=np.frombuffer(w.readframes(w.getnframes()),'<i2').reshape(-1,2).astype(np.float32)/32768; m=x.mean(1); W=1500; N=4096; idx=np.linspace(0,len(m)-N,W).astype(int); h=np.hanning(N)
    S=np.abs(np.fft.rfft(m[idx][:,None][:,0:0] if 0 else np.stack([m[i:i+N]*h for i in idx]),axis=1)); fr=np.geomspace(30,16000,260); b=np.clip((fr*N/sr),1,N//2-1); lo=b.astype(int); hi=np.maximum(lo+1,np.append(lo[1:],lo[-1]+40))
    G=np.stack([S[:,a:c].max(1) for a,c in zip(lo,hi)],0)[::-1]; d=np.clip((20*np.log10(G+1e-6)+20)/75,0,1); im=Image.fromarray((np.stack([d**.8,d**1.6,d**3],2)*255).astype('uint8'))
    k=sr//10; e=np.sqrt((x[:len(x)//k*k]**2).mean(1).reshape(-1,k).mean(1)); db=20*np.log10(e+1e-6); C=Image.new('RGB',(W,340),(12,12,12)); C.paste(im,(0,0)); D=ImageDraw.Draw(C); p=[(i*W/len(db),340-(np.clip(v,-50,0)+50)/50*78) for i,v in enumerate(db)]; D.line(p,fill=(255,120,90)); 
    for t in range(0,int(len(m)/sr),10): D.line([(t*sr/len(m)*W,262),(t*sr/len(m)*W,268)],fill=(200,200,200)); D.text((t*sr/len(m)*W+2,264),str(t),fill=(160,160,160))
    for q in (-12,-24,-36): y=340-(q+50)/50*78; D.line([(0,y),(W,y)],fill=(60,60,60)); D.text((2,y),str(q),fill=(140,140,140))
    side=(x[:,0]-x[:,1])/2; cc=[]; rows.append(C); q=np.percentile(db,[5,25,50,75,95]).round(1); print(f.split('/')[-1],'level pct 5/25/50/75/95',q,'width side/mid dB',round(20*np.log10(side.std()/(m.std()+1e-9)),1),'crest',round(20*np.log10(abs(x).max()/x.std()),1),'bands',[round(10*np.log10((S[:,int(a*N/sr):int(c*N/sr)+1]**2).sum()/(S**2).sum()+1e-9),1) for a,c in ((25,120),(120,400),(400,1500),(1500,5000),(5000,16000))])
o=Image.new('RGB',(1500,340*len(rows)));[o.paste(r,(0,340*i)) for i,r in enumerate(rows)]; o.save(sys.argv[1])
