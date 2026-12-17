"""Design dimensions in mm. Angles are offsets in degrees from a relaxed hand."""
import numpy as np
from math import radians, sin, cos

# Base, segment lengths, resting fan angle and proxy radius. +X is thumbward.
digits = {
    "Thumb": ((26,29,5), (42,31,23), -53, 10),
    "Index": ((29,94,1), (43,25,20), -5, 9),
    "Middle": ((9,99,0), (47,29,21), 0, 9.5),
    "Ring": ((-11,95,1), (44,27,20), 4, 9),
    "Pinky": ((-29,84,4), (35,21,17), 10, 7.5),
}
fingers = list(digits)[1:]

def rotation(axis, degrees):
    """Right-handed rotation matrix, shared by bind geometry and pose tests."""
    i,j = (axis+1)%3, (axis+2)%3
    m = np.eye(3)
    c,s = cos(radians(degrees)),sin(radians(degrees))
    m[i,i],m[j,j],m[i,j],m[j,i] = c,c,-s,s
    return m

def chain(name, angles=(0,0,0,0,0)):
    """Return joint centers, absolute frames and local offsets. Spread before curl."""
    base,lengths,fan,_ = digits[name]
    curl,mid,end,spread,roll = angles
    points,frames = [np.array(base,dtype=float)], []
    offsets = [rotation(2,spread)@rotation(0,curl)@rotation(1,roll),
               rotation(0,mid),rotation(0,end)]
    frame = rotation(2,fan)
    for length,rest,delta in zip(lengths, (12,4,2) if name=='Thumb' else (2,3,2), offsets):
        frame = frame@rotation(0,rest)@delta
        if name=="Thumb" and not frames:
            frame = frame@rotation(1,-105)
        frames.append(frame)
        points.append(points[-1]+frame[:,1]*length)
    # Express the base movement in the rolled thumb bone frame.
    if name=="Thumb":
        offsets[0] = rotation(1,105)@offsets[0]@rotation(1,-105)
    return points,frames,offsets

def contact(name):
    """Find a reachable pair of facing tip pads with bounded joint adjustments.
    This is a design test, never an estimate of a recorded person's pose.
    """
    i = fingers.index(name)
    seed = np.array([32,24,26,50+14*i,-50,40,59,33,0.],float)
    low = [8,0,0,10,-85,15,25,8,-10]
    high = [62,60,65,115,15,80,100,70,12]
    def errors(x):
        a,ta,_ = chain('Thumb',x[:5])
        b,tb,_ = chain(name,[*x[5:],0])
        # Markers are distal poles. Favor opposing terminal directions.
        return np.r_[a[-1]-b[-1], 1.5*(ta[-1][:,1]+tb[-1][:,1]), .009*(x-seed)]
    x = seed.copy()
    for _ in range(90):
        err = errors(x)
        jac = np.column_stack([(errors(x+d)-err)/.01 for d in np.eye(9)*.01])
        step = np.linalg.lstsq(np.vstack([jac,.15*np.eye(9)]),np.r_[-err,np.zeros(9)],rcond=None)[0]
        x = np.clip(x+step,low,high)
    return {'Thumb':x[:5],name:[*x[5:],0]}

def poses():
    """Ordered timeline stops. Unspecified digits stay at rest."""
    fist = (87,100,45,0,0)
    yield 'Open',{}
    for name in fingers:
        yield name+' curl',{name:fist}
    for i,label in enumerate(['Base','Middle joint','End joint']):
        yield label,{'Index':np.eye(5)[i]*65}
    yield 'Together',{n:(-2,-3,-2,a-digits[n][2],0) for n,a in zip(fingers,[3,1,-1,-4])}
    yield 'Spread',{n:(0,0,0,a,0) for n,a in zip(fingers,[-13,-3,8,17])}
    yield 'Hook',{n:(0,91,58,0,0) for n in fingers}
    yield 'Thumb open',{'Thumb':(32,0,0,-8,0)}
    for n in fingers:
        yield 'Touch '+n,contact(n)
    yield 'Fist',{**{n:fist for n in fingers},'Thumb':(56,20,27,54,-56)}
    yield 'Reset',{}

def thumb_tests():
    """Return to neutral between trials so each hinge starts from rest."""
    for label,angles in [
        ('Base only',(35,0,0,0,0)),
        ('Middle MCP only',(0,50,0,0,0)),
        ('End IP only',(0,0,55,0,0)),
        ('Both hinges',(0,50,50,0,0)),
        ('Across palm',(26,18,15,92,-50)),
    ]:
        yield label,{'Thumb':angles}
        yield 'Rest after '+label,{}




