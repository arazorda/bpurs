module Main where

data RProxy :: forall k. Row k -> Type
data RProxy r = RProxy

data Maybe a = Nothing | Just a

-- Stable duplicate label ordering: identical order unifies
sameDupOrder :: RProxy (a :: Int, a :: String, b :: Boolean) -> RProxy (b :: Boolean, a :: Int, a :: String)
sameDupOrder p = p

-- Open/shared tails with duplicate labels
openTail :: forall r. RProxy (a :: Int, a :: String | r) -> RProxy (a :: Int, a :: String | r)
openTail p = p

-- Open record field access & update
getA :: forall r. { a :: Int | r } -> Int
getA r = r.a

bumpA :: forall r. { a :: Int | r } -> { a :: Int | r }
bumpA r = r { a = 100 }

-- Polymorphic row kinds (Row Symbol and Row (Type -> Type))
symRow :: RProxy (x :: "hello", y :: "world")
symRow = RProxy

ctorRow :: RProxy (m :: Maybe)
ctorRow = RProxy

-- Lone-surrogate row labels
surrogateRec :: { "\xD800" :: Int, "\xDC00" :: String }
surrogateRec = { "\xD800": 7, "\xDC00": "lone" }

readSurrogate :: Int
readSurrogate = surrogateRec."\xD800"

resOpen :: { a :: Int, b :: String }
resOpen = bumpA { a: 1, b: "keep" }

resGet :: Int
resGet = getA resOpen
