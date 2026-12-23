module Main where

type Const :: Type -> Type -> Type
type Const a b = a

data Apply :: (Type -> Type) -> Type -> Type
data Apply f x = Apply (f x)

bad :: Apply (Const Int) String -> Int
bad _ = 0
