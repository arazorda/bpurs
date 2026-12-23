module Main where

-- Separate value and type fixities + unary `-`
foreign import intAdd :: Int -> Int -> Int
foreign import intSub :: Int -> Int -> Int
foreign import intMul :: Int -> Int -> Int

negate :: Int -> Int
negate n = intSub 0 n

infixl 6 intAdd as +
infixl 7 intMul as *

data Pair a b = Pair a b

infixr 5 type Pair as :*:
infixr 5 Pair as :*:

-- Value operator precedence + unary `-`
expr1 :: Int
expr1 = -1 + 2 * 3

expr2 :: Int
expr2 = -(1 + 2) * -3

-- Both value and type operator with same symbol `:*:`
pairVal :: Int :*: String :*: Boolean
pairVal = 1 :*: "hi" :*: true
