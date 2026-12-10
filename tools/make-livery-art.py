"""Rebuild the original B-5701 and JA05RK transparent paint sheets (Pillow, NumPy, OpenCV).
Coordinates are registered to the 737 CAD nose, window belt, door sills and fin spar.
The body sheet has a 512-row meridian per side; no photograph is projected onto the model.
"""
from pathlib import Path
import json
import math
import re
import cv2
import numpy as np
from PIL import Image

DIST = Path(__file__).resolve().parents[1] / 'dist'
OUT = DIST / 'liveries'
OUT.mkdir(exist_ok=True)
CAD = np.asarray(json.loads((DIST/'cad-data.js').read_text(encoding='utf8')[15:].strip().rstrip(';'))['body'])
W, H = 4096, 1024
X0, X1, TOP, FLOOR = -72, 1480, 1184, 730
S = W / (X1-X0)
rgb = lambda s: tuple(bytes.fromhex(s.lstrip('#')))
rng = np.random.default_rng(5701)

def curve(d):
    tokens = re.findall(r'[MLCQZ]|[-+]?(?:\d*\.)?\d+', d)
    i=0; result=[]; current=np.zeros(2)
    while i<len(tokens):
        command=tokens[i]; i+=1
        if command=='Z':continue
        count={'M':1,'L':1,'Q':2,'C':3}[command]
        pts=np.array(tokens[i:i+2*count],float).reshape((-1,2));i+=2*count
        if count==1:result.append(pts[0])
        else:
            nodes=np.vstack((current,pts))
            steps=max(5,int(np.linalg.norm(np.diff(nodes,axis=0),axis=1).sum()/2))
            t=np.linspace(0,1,steps+1)[1:,None]
            values=sum(math.comb(count,k)*t**k*(1-t)**(count-k)*v for k,v in enumerate(nodes))
            result.extend(values)
        current=pts[-1]
    return np.asarray(result)

class Drawing:
    def __init__(self,scale,origin,shear=0):
        self.im=np.zeros((math.ceil((TOP-FLOOR)*S),W,4),np.uint8)
        self.scale=scale; self.origin=origin; self.shear=shear
    def pixels(self,p):
        x,y=p.T; ox,oy=self.origin
        return np.column_stack(((x*self.scale+ox-X0)*S,(TOP-(oy-y*self.scale+x*self.shear))*S))
    def patch(self,p,colors,stroke=None):
        if isinstance(p,str):p=curve(p)
        pts=self.pixels(p);lo=np.maximum(np.floor(pts.min(axis=0)-4).astype(int),0)
        hi=np.minimum(np.ceil(pts.max(axis=0)+4).astype(int),self.im.shape[1::-1])
        if (hi<=lo).any():return
        x,y=lo; w,h=hi-lo
        local=np.int32(np.round((pts-lo)*16))
        mask=np.zeros((h,w),np.uint8)
        if stroke is None:cv2.fillPoly(mask,[local],255,cv2.LINE_AA,shift=4)
        else:cv2.polylines(mask,[local],False,255,max(1,round(stroke*self.scale*S)),cv2.LINE_AA,shift=4)
        target=self.im[y:y+h,x:x+w]; alpha=mask[:,:,None].astype(np.float32)/255
        if not isinstance(colors,list):colors=[colors,colors]
        stops=np.array([rgb(c) for c in colors])
        column=np.linspace(0,len(stops)-1,h)
        tone=np.column_stack([np.interp(column,np.arange(len(stops)),stops[:,k]) for k in range(3)])[:,None,:]
        target[:,:,:3]=np.where(target[:,:,3:4]==0,tone,target[:,:,:3]*(1-alpha)+tone*alpha)
        target[:,:,3]=np.maximum(target[:,:,3],mask)
    def oval(self,x,y,rx,ry,angle,colors):
        t=np.linspace(0,np.pi*2,110);a=rx*np.cos(t);b=ry*np.sin(t)
        self.patch(np.column_stack((x+a*np.cos(angle)-b*np.sin(angle),y+a*np.sin(angle)+b*np.cos(angle))),colors)

def peacock():
    d=Drawing(2.03,(-338,1599.1))
    pink=['e32e75','c8135b','a50457','80004c']
    plum=['cf1f69','af0959','8a004c','6c0948']
    def brow(path,colors):
        p=curve(path);p[:,0]=168+(p[:,0]-132)*.86;d.patch(p,colors)
    # Follow the hooked magenta tip and the open, skin-coloured curl in the
    # blue band on both B-5701 nose views. Both edges meet at the same cusp.
    brow('M140 396.2 C143.9 390.6 149.4 387.9 156.9 389 C172 390.1 180.4 397.8 190.8 404.5 C204.3 411.5 217.5 414.7 230 412.9 C217.3 415.3 205.1 412.9 191.2 406.6 C175.5 399.4 162.2 393.5 149.4 394.6 C148 394.6 147.1 394.9 146.7 395.1 C149.4 395.1 151.4 395.8 150.4 396.4 C148.2 398.2 142.9 398.2 140 396.2 Z',pink)
    brow('M132 403.3 C140.8 401.1 150.8 399.8 157.7 404.1 C154.7 405.7 148.6 404.4 142.5 402.6 C146.8 406 154.7 407.7 160.4 405.1 C157.6 401.6 151.8 399.2 145.8 399.2 C155.6 397.9 161.5 401 169.7 405.9 C176.3 409.8 181.6 412.6 186.3 413.5 C197.2 415 207.9 412.9 218.5 414.7 C205.4 414.7 196.9 416 186.1 414.7 C174.5 414 164.4 413.5 154.7 411.6 C144.4 409.6 137.3 407 132 403.3 Z',['58c8ea','42addf','269bcc'])
    brow('M173.8 404.9 C181.6 405.7 185.5 408.2 191.3 409.8 C195.1 411.1 197.4 411.1 199.4 411.3 C194.1 412.4 190.6 411.3 185.8 409.3 C180.8 407 177.3 405.7 173.8 404.9 Z',['ce4a43','b33139'])
    # Neck curves out from below the window belt, the scalloped remiges
    # continue under the wing instead of ending at a photographic occlusion.
    bird='M275 356 C286 355 289 359 284 367 C277 380 292 393 314 393 C332 394 349 381 360 374 C357 383 345 390 340 394 C355 390 366 384 379 380 C374 387 368 393 359 397 C382 387 410 381 445 385 C419 386 394 395 382 405 C418 410 458 401 480 398 C508 394 529 389 551 388 C516 398 485 412 455 422 C402 437 334 434 298 416 C276 406 271 397 272 386 C271 370 282 366 275 356 Z'
    d.patch(bird,pink)
    d.patch('M276 352.6 C277.4 345.9 285.6 350.0 289.2 348.4 Q293.5 347.0 290.7 344.1 C297.8 348.1 299.3 351.7 295.7 352.6 C291.4 353.8 284.8 349.0 279.6 350.7 Q277.2 351.1 276 352.6 Z',['990e49','79093e','6f123d'])
    # Fine graduated vanes, strongest toward the tapered remiges.
    for i in range(17):
        z=i/16
        d.patch(f'M{288+12*z} {393+14*z} C{322+12*z} {429-8*z} {383+16*z} {420-6*z} {431+25*z} {411-6*z}', '#ad125c' if i%2 else '#b21561',.14)
    # Three individual comma curls sit below the forward cabin windows.
    clouds=[
      'M0 88 C25 91 54 79 68 56 C75 44 74 32 67 30 C62 28 58 31 57 35 C64 32 68 38 64 46 C60 55 48 57 42 50 C37 44 39 39 36 37 C27 35 25 24 32 17 C33 9 40 6 48 7 C52 -1 63 -2 70 4 C79 7 79 16 80 25 C83 45 73 64 58 75 C39 88 17 93 0 88 Z',
      'M44 88 C70 80 81 62 91 39 C96 26 102 12 115 7 C122 -2 135 0 140 8 C147 5 155 9 157 17 C170 16 176 25 171 37 C170 46 161 49 152 46 C142 44 139 34 144 29 Q137 29 134 38 C130 48 119 50 110 45 C103 40 104 32 110 28 Q102 28 96 41 C81 70 68 83 44 88 Z',
      'M75 85 C90 81 96 74 105 65 C112 57 123 54 131 58 C137 59 140 65 138 69 C146 77 141 87 134 89 C128 97 116 94 114 87 C107 85 105 78 108 73 C111 67 119 68 119 73 Q115 76 120 79 C126 81 130 77 126 71 C122 65 115 66 109 70 Q97 82 75 85 Z']
    for path in clouds:
        p=curve(path)*[.17,.17]+[293,375]
        d.patch(np.vstack((p,p[0])),'#fffaf3',.85)
        d.patch(p,['75cbee','4ab6e8','42a9d4'])
    d.patch('M463 421 C523 422 614 414 687 382 Q632 424 499 429 Z',plum)
    d.patch('M502 420 C575 416 651 393 675 370 C663 389 646 403 621 411 C664 395 691 379 710 367 C696 391 658 411 595 424 Z',pink)
    def feather(root,tip,w,lean):
        a=np.array(root);t=np.array(tip)
        # The feather eye is nested in its own terminal vane, sharing its
        # local shear and taper so the metallic centre cannot drift off-shaft.
        tilt=.48+lean
        dy=a[1]-t[1]; dx=(a[0]-t[0]+tilt*dy)/w
        def project(points):
            xx,yy=points.T
            return np.column_stack((t[0]+xx*w-tilt*yy,t[1]+yy))
        blade=f'M{dx} {dy} C{dx*.60} {dy*.91} -10 47 -11 24 C-12 12 -8 .8 -1 0 C9 -2 15 7 12 20 C11 31 5 42 -5 50 Q-2 47 1 42 C-11 {dy*.69} {dx*.48} {dy*.94} {dx} {dy} Z'
        d.patch(project(curve(blade)),pink)
        for j in range(1,9):
            z=j/10
            path=f'M{dx+2} {dy-.4} Q{dx*.42} {dy*.85-z*3} {-7+z*2} {42-z*13} Q{-11+z*5} {24-z*8} {-3+z*2} {5+z*3}'
            d.patch(project(curve(path)),'#bc145f' if j%2 else '#b10c59',.15)
        # Both references show a red crescent running round the upper
        # shoulder of the blue centre, with white visible on either side.
        eye=curve('M0 -1 C.65 -1 1 -.55 1 -.13 C1 .45 .46 .85 0 1 C-.42 .74 -1 .33 -1 -.15 C-1 -.63 -.60 -1 0 -1 Z')
        for cx,cy,rx,ry,col in [
            (1,14.5,8.15,11.6,'f6f5e9'), (1,14.55,7.8,11.25,'72b746'),
            (1.12,15.35,6.54,10.15,'fffaf0'), (1.28,15.88,5.80,8.85,'d32a38'),
            (1.52,17.48,5.34,7.70,'fffdf3'), (1.68,18.30,4.66,6.62,'3159a0'),
            (1.65,18.67,3.40,5.53,'273878')
        ]:
            d.patch(project(eye*[rx,ry]+[cx,cy]),col)
    for r,t,w,l in [((609,416),(802,290),1.08,.04),((587,420),(765,313),.85,.07),((566,421),(733,345),.70,.12)]:
        feather(r,t,w,l)
    d.patch('M650 408 C720 389 763 364 798 322 C806 312 808 309 811 308 C806 330 763 376 711 397 Q677 408 650 408 Z',pink)
    for x,y,s,tilt in [(675,409,.70,-.24),(718,397,1.13,-.21),(770,388,.85,-.37),(793,366,.63,-.57),(798,378,.59,-.42),(749,398,.49,-.31)]:
        p=curve('M-69 7 C-45 6 -23 3 -8 -4 C5 -10 16 -6 13 0 C11 7 0 9 -7 5 Q-35 11 -69 7 Z')*s
        mat=np.array([[math.cos(tilt),math.sin(tilt)],[-math.sin(tilt),math.cos(tilt)]])
        d.patch(p@mat+[x,y],plum)
        for dx,dy,rx,ry,col in [(0,0,6.8,2.9,'7caf50'),(.2,.12,5.85,2.5,'fff9ea'),(.30,.2,5.04,2.02,'ce2a38'),(.75,.45,4.17,1.73,'fffaf0'),(.98,.58,3.36,1.41,'304780')]:
            d.oval(x+(4+dx)*s,y+dy*s,rx*s,ry*s,tilt,col)
    return d

def whale():
    d=Drawing(1.52,(-176,1492),-.025)
    outline='M18 424 C73 367 120 342 173 341 C238 338 294 365 339 375 C402 389 460 394 494 396 C513 398 539 379 561 376 C576 372 581 378 587 394 Q592 407 604 408 L678 406 C695 405 708 391 720 395 C731 398 727 414 738 417 L797 415 C821 412 825 397 843 388 C870 372 914 368 944 372 Q952 375 934 378 C901 384 881 397 869 416 Q858 430 868 445 Q876 454 859 454 Q840 453 825 444 L803 446 C770 452 754 457 735 458 Q729 458 719 465 Q710 471 699 465 L666 459 C605 465 539 469 480 468 Q446 477 408 476 Q392 476 379 464 Q358 478 327 477 Q317 475 305 467 C241 471 171 468 111 463 Q51 458 18 444 Z'
    d.patch(outline,'#192332')
    points=curve(outline)
    # Blue face overlays its dark belly/crown outline; spray transitions
    # follow physical height, then both sides are inverse-projected below.
    center=np.array([469,416]); inner=(points-center)*[.997,.960]+center
    d.patch(inner,['0077c8','0874c5','0667b8','0756a4','05488e','173d6b'])
    for i,x in enumerate([344,376,407,453,490,532,556,588,635,668,702,725,751,784]):
        top=373+6*math.sin(i*1.4);end=448+6*math.cos(i*1.6);bend=8*math.cos(i*.48);w=2.2+i%3*.35
        p=f'M{x-w} {top} Q{x-w+2} {top-2.2} {x+w} {top+.5} C{x+bend+3} {top+24} {x+bend+11} {end-16} {x+bend+4} {end} Q{x+bend+2} {end+2} {x+bend+1} {end} C{x+bend+5} {end-17} {x+bend+1} {top+18} {x-w} {top} Z'
        d.patch(p,['e0eff5','fffdf2','f3f5ed']); 
    d.patch('M378 452 C410 458 439 455 465 448 Q437 463 405 473 Q389 473 378 452 Z',['f9f8ed','d7e3e1','b3cbd1'])
    d.patch('M710 457 C758 452 804 442 839 434 C815 448 778 454 751 460 L728 466 Z',['fcfaf0','e0e8e5'])
    # Run one inside-mask clip, so the bars never spill over the dorsal outline.
    return d,outline

def remap(d,lo,hi):
    x=np.linspace(X0,X1,W,endpoint=False)+.5/S
    theta=(np.arange(H//2)[:,None]+.5)*math.pi/(H//2)
    y=(hi+lo)/2+(hi-lo)/2*np.cos(theta)
    mx=np.broadcast_to(np.asarray(np.arange(W),np.float32),(H//2,W))
    my=np.float32((TOP-y)*S-.5)
    return cv2.remap(d.im,mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)

def spots(img,side):
    xgrid=X0+(np.arange(W)+.5)/S
    def sec(x):
        return [np.interp(x,CAD[:,0],CAD[:,k]) for k in (1,2,3)]
    base=img.copy();mask=(base[:,:,2].astype(int)>base[:,:,0].astype(int)+80)&(base[:,:,3]>230)
    stamps=[]
    def dot(x,theta,r,stretch=1,seam=False):
        lo,hi,w=sec(x);rad=(hi-lo)/2
        arc=math.hypot(rad*math.sin(theta),w*math.cos(theta))
        xl=x-.35;xr=x+.35
        l=sec(xl);rr=sec(xr)
        def surf(s):return (s[0]+s[1])/2+(s[1]-s[0])/2*math.cos(theta),s[2]*math.sin(theta)
        yl,zl=surf(l);yr,zr=surf(rr)
        along=math.sqrt(1+((yr-yl)/.7)**2+((zr-zl)/.7)**2)
        rx=r/max(1,along)*S; ry=r/max(3,arc)*512/math.pi*stretch
        cx=(x-X0)*S;cy=theta/math.pi*512
        if cy-ry<0 and not seam:return
        xyz=np.array([x,(lo+hi)/2+rad*math.cos(theta),w*math.sin(theta)])
        if any(abs(x-c[0])<r+rr+2.2 and np.linalg.norm(xyz-c)<r+rr+2.2 for c,rr in stamps):return
        stamps.append((xyz,r))
        cv2.ellipse(img,(round(cx*16),round(cy*16)),(max(1,round(rx*16)),max(1,round(ry*16))),0,0,360,(246,249,239,255),-1,cv2.LINE_AA,4)
    rs=np.random.default_rng(1905 if side==1 else 2017)
    bars=[344,376,407,453,490,532,556,588,635,668,702,725,751,784]
    # Both halves share a crown row. Local 3-D spacing keeps adjacent discs
    # separate where the transverse sections converge towards the radome.
    for xx in np.arange(-48.0,480.0,27.5):
        if mask[0,round((xx-X0)*S)]:dot(xx,0,3.1+.8*math.sin(xx*.12),1,True)
    for row in range(12):
        for col in range(43):
            xx=55+col*17.5+(row%2)*7+rs.uniform(-3.8,3.8)
            x=1.52*xx-176;theta=(row+.57+rs.uniform(-.21,.21))*math.pi/13
            if x<CAD[0,0]+3 or xx>815:continue
            lo,hi,w=sec(x);e=(lo+hi+(hi-lo)*math.cos(theta))/2
            yy=(1492-.025*xx-e)/1.52
            if any(abs(xx-b-4)<7 for b in bars) or (335>xx>245 and yy>430) or math.hypot(xx-124,yy-457)<12:continue
            if xx>793 or not 0<=round((x-X0)*S)<W or not mask[min(511,round(theta*512/math.pi)),round((x-X0)*S)]:continue
            r=1.52*rs.uniform(2.3,4.95)
            dot(x,theta,r,rs.uniform(.92,1.06))
            if (row*3+col)%8==0:dot(x+r*1.55,theta+.08,r*.30)
    img[~mask]=base[~mask]
    return img

def write(name):
    if name=='peacock':body=peacock()
    else:body,outline=whale()
    if name=='jinbei':
        # Protect the shark silhouette while letting the dark gills extend beneath it.
        alpha=np.zeros(body.im.shape[:2],np.uint8)
        cv2.fillPoly(alpha,[np.int32(body.pixels(curve(outline))*16)],255,cv2.LINE_AA,shift=4)
        body.im[:,:,3]=np.minimum(body.im[:,:,3],alpha)
    x=X0+(np.arange(W)+.5)/S
    lo=np.interp(x,CAD[:,0],CAD[:,1]);hi=np.interp(x,CAD[:,0],CAD[:,2])
    drop=np.interp(x,[397,452,515,589,665,705,751,785,813],[0,1.1,6.1,7.4,5.7,5.2,4.2,2.3,0],left=0,right=0)
    lo-=drop
    halves=[]
    for side in (1,-1):
        img=remap(body,lo,hi)
        if name=='jinbei':
            img=spots(img,side)
            detail=Drawing(1.52,(-176,1492),-.025)
            for xx,yy,h,shift in [(257,433,35,5.8),(273,434,28,4.7),(293,433,24,2.8),(309,432,22,1.3),(325,432,20,0)]:
                xx+=shift if side==1 else 0
                p=curve('M0 0 C7 2 15 12 12 20 C10 26 5 32 0 35 C4 28 7 23 7 17 C7 10 4 4 0 0 Z')*[1,h/35]+[xx,yy]
                detail.patch(p+[-.6,.55],'#375275')
                detail.patch(p,['25323c','10151e','091328'])
            for rx,ry,col in [(9.1,8.3,'243a4b'),(8.65,7.87,'f3f4e9'),(6.2,5.75,'142431'),(4.13,4.02,'10171d')]:
                detail.oval(124,457,rx,ry,-.12,col)
            overlay=remap(detail,lo,hi);alpha=overlay[:,:,3:4].astype(np.float32)/255
            img[:,:,:3]=np.uint8(img[:,:,:3]*(1-alpha)+overlay[:,:,:3]*alpha)
            img[:,:,3]=np.maximum(img[:,:,3],overlay[:,:,3])
        halves.append(img)
    def save(image,part,quality):
        target=OUT/f'{name}-{part}.webp'
        Image.fromarray(image).save(target,'WEBP',quality=quality,method=6,exact=True,alpha_quality=98)
        print(target.name,target.stat().st_size)
    save(np.vstack(halves),'body',91)
    if name=='jinbei':
        return  # White fin, crane and fasteners are drawn directly by the worker.
    # Both sides have separate upright inscriptions; vector badges are added
    # only by the runtime. The white primer stays transparent in the WebP.
    u=(np.arange(1024)+.5)/1024
    v=(np.arange(512)+.5)/512
    mx=np.broadcast_to(np.float32((1030+u*(1480-1030)-X0)*S-.5),(512,1024))
    my=np.broadcast_to(np.float32((TOP-(1185-v*(1185-883)))*S-.5)[:,None],(512,1024))
    tail=cv2.remap(body.im,mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
    save(np.vstack([tail,tail]),'fin',94)

if __name__=='__main__':
    for livery in ('peacock','jinbei'):write(livery)

