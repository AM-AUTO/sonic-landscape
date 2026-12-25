import numpy as np,sys,glob,os
from scipy.signal import stft
for p in sorted(glob.glob(sys.argv[1]+'/*.f32')):
    x=np.fromfile(p,np.float32).reshape(-1,2); m=x.mean(1); w=11025
    e=np.array([20*np.log10(np.sqrt(np.mean(m[i:i+w]**2))+1e-6) for i in range(0,len(m)-w,w)])
    f,t,Z=stft(m,44100,nperseg=4096); P=np.abs(Z)**2; tot=P.sum(0)+1e-12; cen=(P*f[:,None]).sum(0)/tot; b=[P[(f>=a)&(f<c)].sum()/P.sum() for a,c in((0,80),(80,250),(250,1000),(1000,4000),(4000,20000))]
    fl=np.exp(np.log(P[20:700]+1e-14).mean(0))/P[20:700].mean(0)
    bar=''.join('▁▂▃▄▅▆▇█'[int(np.clip((v+36)/30*8,0,7))] for v in e)
    print(os.path.basename(p)[:-4].ljust(9),bar,'range %.0f'%(np.percentile(e,95)-np.percentile(e,5)),'centroid %d-%d'%(np.percentile(cen,10),np.percentile(cen,90)),'bands',' '.join('%2d'%(100*v) for v in b),'flat %.3f'%np.median(fl))
